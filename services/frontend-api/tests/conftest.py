import os

# Test values; set before frontend_api.config is imported
os.environ.setdefault("SES_JWT_SECRET", "test-secret-of-at-least-thirty-two-characters")
os.environ.setdefault("REFRESH_COOKIE_SECURE", "false")
os.environ.setdefault("SES_TOKEN_FRONTEND", "test-frontend")


import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def reset_login_limiter():
    """Failed logins of one test must not lock out the next."""
    from frontend_api.authentication import login_limiter

    login_limiter.reset()
    yield
    login_limiter.reset()
