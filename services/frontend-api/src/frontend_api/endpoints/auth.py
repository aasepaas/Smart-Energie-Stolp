"""Login, token refresh, logout and changing your own password."""

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status

from .. import authentication, config, query_builder
from ..authentication import Principal, current_user, login_limiter
from ..query_executor import Session, get_login_session
from ..schemas import CurrentUser, LoginRequest, PasswordChange, TokenResponse

router = APIRouter(prefix="/auth", tags=["authentication"])


def _current(account: dict) -> CurrentUser:
    return CurrentUser(id=account["user_id"], email=account["email"], role=account["role"],
                       participant_id=account["participant_id"],
                       must_change_password=account["must_change_password"])


def _issue_tokens(response: Response, account: dict) -> TokenResponse:
    user = authentication.principal(account["user_id"], account["role"], account["participant_id"])
    response.set_cookie(
        config.REFRESH_COOKIE_NAME,
        authentication.create_refresh_token(user.user_id, account["email"]),
        max_age=config.REFRESH_TOKEN_HOURS * 3600,
        path=config.REFRESH_COOKIE_PATH,
        secure=config.REFRESH_COOKIE_SECURE,
        httponly=True,
        samesite="strict",
    )
    return TokenResponse(
        access_token=authentication.create_access_token(user),
        expires_in=config.ACCESS_TOKEN_MINUTES * 60,
        user=_current(account),
    )


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, response: Response,
          db: Session = Depends(get_login_session, scope="function")):
    """Checks email and password; returns an access token and sets the refresh cookie.
    After too many failed attempts for one address: 429 for a while."""
    login_limiter.check(body.email)
    account = query_builder.account_by_email(db, body.email)
    if not authentication.verify_password(account and account["password_hash"], body.password):
        login_limiter.failed(body.email)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    login_limiter.succeeded(body.email)
    return _issue_tokens(response, account)


@router.post("/refresh", response_model=TokenResponse)
def refresh(response: Response,
            refresh_token: str | None = Cookie(None, alias=config.REFRESH_COOKIE_NAME),
            db: Session = Depends(get_login_session, scope="function")):
    """New access token from the refresh cookie. The account is loaded again, so a changed
    role, e-mail address or a deleted account takes effect at the next refresh."""
    if not refresh_token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Refresh token missing")
    user_id, _email = authentication.decode_refresh_token(refresh_token)
    account = query_builder.account_by_id(db, user_id)
    if account is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account no longer exists")
    return _issue_tokens(response, account)


@router.post("/logout", status_code=204)
def logout(response: Response):
    """Removes the refresh cookie. The access token stays valid until it expires."""
    response.delete_cookie(
        config.REFRESH_COOKIE_NAME,
        path=config.REFRESH_COOKIE_PATH,
        secure=config.REFRESH_COOKIE_SECURE,
        httponly=True,
        samesite="strict",
    )


@router.get("/me", response_model=CurrentUser)
def me(user: Principal = Depends(current_user),
       db: Session = Depends(get_login_session, scope="function")):
    """The logged in user, as stored now (e-mail, role, whether the password must change)."""
    account = query_builder.account_by_id(db, user.user_id)
    if account is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account no longer exists")
    return _current(account)


@router.post("/password", response_model=TokenResponse)
def change_password(body: PasswordChange, response: Response,
                    user: Principal = Depends(current_user),
                    db: Session = Depends(get_login_session, scope="function")):
    """Changes your own password after checking the current one (any role). Clears
    must_change_password and returns fresh tokens. Wrong attempts count for the limit."""
    key = f"user:{user.user_id}"
    login_limiter.check(key)
    account = query_builder.account_by_id(db, user.user_id)
    if account is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account no longer exists")
    if not authentication.verify_password(account["password_hash"], body.current_password):
        login_limiter.failed(key)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Current password is wrong")
    if body.new_password == body.current_password:
        raise HTTPException(422, "The new password must differ from the current one")
    login_limiter.succeeded(key)
    query_builder.set_own_password(db, user.user_id, authentication.hash_password(body.new_password))
    return _issue_tokens(response, {**account, "must_change_password": False})
