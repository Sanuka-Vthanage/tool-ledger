# AGENTS.md

## Commands
- Tests: `python -m pytest -q`
- Lint: `python -m ruff check .`
- Compile check: `python -m compileall app tests`

## Notes
- Run tests before committing service logic changes.
- Keep business logic in `app/services/`.
- Use Decimal/Numeric(12,2) for money.
