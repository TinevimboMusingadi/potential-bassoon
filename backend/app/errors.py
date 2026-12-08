"""Error shape (contracts/api.md): {"error": {"code", "message"}} with a proper HTTP status."""
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ApiError(HTTPException):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(status_code=status, detail={"code": code, "message": message})
        self.code, self.message = code, message


def api_error(status: int, code: str, message: str) -> ApiError:
    return ApiError(status, code, message)


def install(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def _http(_: Request, exc: HTTPException):
        d = exc.detail
        if isinstance(d, dict) and "code" in d:
            body = {"error": d}
        else:
            body = {"error": {"code": "http_error", "message": str(d)}}
        return JSONResponse(body, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def _val(_: Request, exc: RequestValidationError):
        return JSONResponse({"error": {"code": "validation_error", "message": str(exc.errors()[:3])}}, status_code=422)
