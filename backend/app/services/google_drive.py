"""The few Google Drive calls that backups need. The permission asked for covers only files this app makes."""

import os
from urllib.parse import urlencode

import requests
from flask import current_app

SCOPE = "https://www.googleapis.com/auth/drive.file"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
API = "https://www.googleapis.com/drive/v3"
UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files"
FOLDER_NAME = "ToolLedger Backups"
FOLDER_TYPE = "application/vnd.google-apps.folder"
CALLBACK_PATH = "/api/v1/backups/google/callback"
TIMEOUT = (10, 20)
UPLOAD_TIMEOUT = (10, 600)


class DriveError(Exception):
    """Something Google refused or did not answer, with a message meant for people."""


class AccessLost(DriveError):
    """Google no longer accepts the link: access was withdrawn or has run out."""


class NotFound(DriveError):
    pass


def configured():
    config = current_app.config
    return bool(config["GOOGLE_CLIENT_ID"] and config["GOOGLE_CLIENT_SECRET"])


def _redirect_uri():
    return current_app.config["PUBLIC_URL"].rstrip("/") + CALLBACK_PATH


def consent_url(state):
    return f"{AUTH_URL}?" + urlencode(
        {
            "client_id": current_app.config["GOOGLE_CLIENT_ID"],
            "redirect_uri": _redirect_uri(),
            "response_type": "code",
            "scope": SCOPE,
            # Together these make Google send a refresh token every time, which nightly backups need.
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )


def _call(method, url, *, access_token=None, timeout=TIMEOUT, **options):
    headers = options.pop("headers", {})
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    try:
        response = requests.request(method, url, headers=headers, timeout=timeout, **options)
    except requests.RequestException as error:
        current_app.logger.warning("Google could not be reached: %s", type(error).__name__)
        raise DriveError("Google Drive could not be reached. Check the internet connection.") from error
    if response.ok:
        return response
    # Google's reply to a refused call holds no tokens, so it is safe to log. An upload's address does, after the "?".
    current_app.logger.warning("Google refused %s %s: %s %s", method, url.split("?")[0], response.status_code, response.text[:500])
    if "invalid_grant" in response.text:
        raise AccessLost("Google Drive is no longer linked. Connect it again.")
    if "invalid_client" in response.text:
        raise DriveError("Google refused the client id or secret in the server's settings.")
    if response.status_code == 404:
        raise NotFound("That file is not in Google Drive.")
    if "storageQuotaExceeded" in response.text:
        raise DriveError("Google Drive is full. Free some space, then try again.")
    raise DriveError(f"Google Drive refused the request ({response.status_code}).")


def _token(**fields):
    config = current_app.config
    data = {"client_id": config["GOOGLE_CLIENT_ID"], "client_secret": config["GOOGLE_CLIENT_SECRET"], **fields}
    return _call("POST", TOKEN_URL, data=data).json()


def exchange_code(code):
    """The access and refresh tokens for the code Google sent back."""
    tokens = _token(grant_type="authorization_code", code=code, redirect_uri=_redirect_uri())
    if not tokens.get("refresh_token") or SCOPE not in tokens.get("scope", "").split():
        raise DriveError("Google did not give permission to save files.")
    return tokens["access_token"], tokens["refresh_token"]


def get_access_token(refresh_token):
    return _token(grant_type="refresh_token", refresh_token=refresh_token)["access_token"]


def revoke(refresh_token):
    _call("POST", REVOKE_URL, data={"token": refresh_token})


def account_email(access_token):
    about = _call("GET", f"{API}/about", access_token=access_token, params={"fields": "user(emailAddress)"}).json()
    return about.get("user", {}).get("emailAddress")


def find_or_create_folder(access_token):
    query = f"name = '{FOLDER_NAME}' and mimeType = '{FOLDER_TYPE}' and trashed = false"
    params = {"q": query, "fields": "files(id)", "pageSize": 1}
    found = _call("GET", f"{API}/files", access_token=access_token, params=params).json()["files"]
    if found:
        return found[0]["id"]
    body = {"name": FOLDER_NAME, "mimeType": FOLDER_TYPE}
    return _call("POST", f"{API}/files", access_token=access_token, params={"fields": "id"}, json=body).json()["id"]


def folder_exists(access_token, folder_id):
    try:
        folder = _call("GET", f"{API}/files/{folder_id}", access_token=access_token, params={"fields": "trashed"}).json()
    except NotFound:
        return False
    return not folder.get("trashed")


def upload(access_token, path, *, name, folder_id):
    """Sends a file from disk without reading it all into memory. Returns its id in Drive."""
    size = os.path.getsize(path)
    start = _call(
        "POST",
        UPLOAD_URL,
        access_token=access_token,
        params={"uploadType": "resumable", "fields": "id,size"},
        headers={"X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": str(size)},
        json={"name": name, "parents": [folder_id]},
    )
    with open(path, "rb") as file:
        saved = _call(
            "PUT", start.headers["Location"], access_token=access_token, timeout=UPLOAD_TIMEOUT, data=file
        ).json()
    if int(saved.get("size", -1)) != size:
        raise DriveError("The file did not reach Google Drive whole.")
    return saved["id"]


def delete(access_token, file_id):
    try:
        _call("DELETE", f"{API}/files/{file_id}", access_token=access_token)
    except NotFound:
        pass  # Someone removed it by hand.
