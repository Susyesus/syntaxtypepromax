package com.syntaxtype.demo.core.security;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.access.AccessDeniedHandlerImpl;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;

import java.nio.charset.StandardCharsets;

/**
 * What an account can do while it has a temporary password: one from a reset, or
 * the one an admin gives a new teacher. Until it chooses its own, it can only do
 * that (Change password, or account setup for a new teacher) and read its own
 * profile, which the app needs to know which of those to show. Without this,
 * anyone who saw the temporary password could use the account through the API for
 * as long as nobody changed it.
 *
 * The flag is read from the account JwtAuthFilter loads on every request, not from
 * the token, so it is never out of date.
 */
final class TemporaryPasswordAccess {

    static final String MESSAGE = "Choose a new password to continue.";

    private static final String BODY =
            "{\"status\":403,\"error\":\"Forbidden\",\"message\":\"" + MESSAGE + "\"}";

    private TemporaryPasswordAccess() {
    }

    /** Signed in, with a password the account chose itself. */
    static AuthorizationManager<RequestAuthorizationContext> passwordChosen() {
        return (authentication, context) -> {
            Authentication auth = authentication.get();
            return new AuthorizationDecision(signedIn(auth) && !temporary(auth));
        };
    }

    /** Signed in; with a temporary password, only for the account's own {userId}. */
    static AuthorizationManager<RequestAuthorizationContext> ownAccountWhileTemporary() {
        return (authentication, context) -> {
            Authentication auth = authentication.get();
            return new AuthorizationDecision(signedIn(auth)
                    && (!temporary(auth) || isOwn(auth, context.getVariables().get("userId"))));
        };
    }

    /** Tells a temporary account why it was refused; anyone else is refused as before. */
    static AccessDeniedHandler deniedHandler() {
        AccessDeniedHandler usual = new AccessDeniedHandlerImpl();
        return (request, response, denied) -> {
            if (!temporary(SecurityContextHolder.getContext().getAuthentication())) {
                usual.handle(request, response, denied);
                return;
            }
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.getWriter().write(BODY);
        };
    }

    private static boolean signedIn(Authentication auth) {
        return auth != null && auth.isAuthenticated() && !(auth instanceof AnonymousAuthenticationToken);
    }

    private static boolean temporary(Authentication auth) {
        return auth != null
                && auth.getPrincipal() instanceof CustomUserDetails details
                && details.getUser().isTempPassword();
    }

    private static boolean isOwn(Authentication auth, String userId) {
        return auth.getPrincipal() instanceof CustomUserDetails details
                && String.valueOf(details.getUser().getUserId()).equals(userId);
    }
}
