/** The web server: the JSON API under /api/v1 and, outside development, the built frontend. */
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { MongoClientBulkWriteError, MongoError, MongoNetworkError, MongoServerError, MongoServerSelectionError } from "mongodb";

import { Body } from "./api/body.js";
import { type Call, COOKIE, cookieOptions, type Route, routes } from "./api/routes.js";
import type { Store } from "./db/store.js";
import type { User } from "./db/types.js";
import { type Fields, Forbidden, HttpError, notFound, RuleError } from "./errors.js";
import { checkSession } from "./services/sessions.js";

export const API = "/api/v1";
/** Browsers do not let another site send this header, so requiring it on every change blocks forged requests. */
const CLIENT_HEADER = "x-requested-with";
const CLIENT_NAME = "ToolLedger";
const HOSTS = new Set(["localhost", "127.0.0.1"]);

const PAGE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  // Only the app's own files may run. Inline styles are allowed because Radix (dialogs, menus) adds them.
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
};

const sentence = (text: string) => {
  const full = (text.trim() || "That is not valid.").replace(/^./u, (first) => first.toUpperCase());
  return /[.!?]$/.test(full) ? full : `${full}.`;
};

const fail = (reply: FastifyReply, status: number, code: string, message: string, fields: Fields = {}) => reply.status(status).send({ error: { code, message, fields } });

const isDuplicate = (error: unknown) =>
  (error instanceof MongoServerError && error.code === 11000) || (error instanceof MongoClientBulkWriteError && [...error.writeErrors.values()].some((one) => one.code === 11000));
const isAway = (error: unknown): boolean =>
  error instanceof MongoServerSelectionError ||
  error instanceof MongoNetworkError ||
  (error instanceof MongoError && (/Timeout|NotConnected|TopologyClosed|PoolCleared/.test(error.name) || (error.cause !== undefined && isAway(error.cause))));

function answerError(store: Store, error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof HttpError) return fail(reply.headers(error.headers), error.status, error.code, error.message);
  if (error instanceof RuleError) return fail(reply, 400, "invalid", sentence(error.message), error.fields);
  if (error instanceof Forbidden) return fail(reply, 403, "forbidden", sentence(error.message));
  if (isDuplicate(error)) {
    store.log.warn("The database refused a duplicate");
    return fail(reply, 409, "conflict", "Someone else changed this at the same time. Reload the page and try again.");
  }
  if (isAway(error)) {
    store.log.error(error, "The database could not be reached");
    const message = "The shop's data could not be reached. Check the internet connection, then try again.";
    return fail(reply, 503, "database_away", request.method === "GET" ? message : `${message} This may still have been saved, so check first.`);
  }
  const status = (error as { statusCode?: number }).statusCode ?? 500;
  if (status === 413) return fail(reply, 413, "too_large", "The request is too large.");
  if (status >= 400 && status < 500) return fail(reply, status, "bad_request", "The request could not be read.");
  store.log.error(error, "Unhandled error");
  return fail(reply, 500, "server_error", "Something went wrong. Reload the page to see what was saved, then try again.");
}

async function signedIn(store: Store, request: FastifyRequest, reply: FastifyReply): Promise<User> {
  const token = request.cookies[COOKIE];
  if (!token) throw new HttpError(401, "unauthenticated", "Please sign in.");
  // The app sends X-Idle when nobody has touched it for a while, so its own refreshes do not keep a session open.
  const user = await checkSession(store, token, request.headers["x-idle"] === undefined);
  if (user) return user;
  void reply.clearCookie(COOKIE, cookieOptions); // Say it once; after that the browser is simply signed out.
  throw new HttpError(401, "session_expired", "Your session has ended. Please sign in again.");
}

const handler = (store: Store, { access, handle }: Route) =>
  async function (request: FastifyRequest, reply: FastifyReply) {
    if (request.method !== "GET" && request.headers[CLIENT_HEADER] !== CLIENT_NAME)
      throw new HttpError(403, "bad_client", "This request did not come from the ToolLedger app.");
    const user = access === "public" ? null : await signedIn(store, request, reply);
    if (user && Array.isArray(access) && user.role !== "owner" && !access.includes(user.role)) throw new Forbidden("Your role does not allow this.");
    const query = Object.fromEntries(Object.entries(request.query as Record<string, string | string[]>).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value]));
    const call: Call = {
      store, user: user as User, token: request.cookies[COOKIE], params: request.params as Record<string, string>, query, body: () => Body.of(request.body), request, reply,
    };
    return handle(call);
  };

export async function createApp(store: Store): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024, routerOptions: { maxParamLength: 20_000 } });
  await app.register(fastifyCookie);

  // A body that is not JSON reads as missing; routes that need one then say that it could not be read.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (request, text, done) => {
    let data: unknown;
    try {
      if (request.headers["content-type"]?.startsWith("application/json")) data = JSON.parse(String(text));
    } catch {
      data = undefined;
    }
    done(null, data);
  });
  app.setErrorHandler((error, request, reply) => answerError(store, error, request, reply));

  // Another site that points its own name at this PC is turned away.
  app.addHook("onRequest", async (request) => {
    if (!HOSTS.has(request.hostname)) throw new HttpError(403, "bad_host", "Open ToolLedger from the app.");
  });

  await app.register(
    async (api) => {
      api.addHook("onRequest", async (_request, reply) => void reply.header("Cache-Control", "no-store"));
      for (const route of routes) api.route({ method: route.method, url: route.path, handler: handler(store, route) });
      api.setNotFoundHandler(() => {
        throw notFound();
      });
    },
    { prefix: API },
  );

  const { staticDir } = store.config;
  if (staticDir) {
    await app.register(fastifyStatic, {
      root: staticDir,
      wildcard: true,
      cacheControl: false,
      setHeaders: (reply, path) => {
        for (const [name, value] of Object.entries(PAGE_HEADERS)) reply.header(name, value);
        // Built files have a hash in their name, so they never change. index.html is checked each time.
        reply.header("Cache-Control", /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }
  // Every other address is a page of the app.
  app.setNotFoundHandler((request, reply) => {
    if (staticDir && request.method === "GET" && !request.url.startsWith("/assets/")) return reply.sendFile("index.html");
    throw notFound();
  });
  return app;
}
