package com.syntaxtype.demo.features.user.service;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;

/**
 * The rules for a password someone chooses for themselves: in Change password and
 * in a new teacher's account setup. The frontend mirrors them in passwordChange.js.
 */
final class NewPasswordRules {

    static final int MIN_LENGTH = 8;

    // bcrypt only reads the first 72 bytes, and Spring Security rejects anything
    // longer with an IllegalArgumentException, which would surface as a 500.
    static final int MAX_BYTES = 72;

    private NewPasswordRules() {
    }

    static void check(String newPassword) {
        if (newPassword == null || newPassword.isEmpty()) {
            throw badRequest("New password is required.");
        }
        if (newPassword.codePointCount(0, newPassword.length()) < MIN_LENGTH) {
            throw badRequest("New password must be at least " + MIN_LENGTH + " characters.");
        }
        if (newPassword.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw badRequest("New password must be at most " + MAX_BYTES + " bytes.");
        }
    }

    static void checkDifferent(String newPassword, String currentHash, PasswordEncoder encoder) {
        if (encoder.matches(newPassword, currentHash)) {
            throw badRequest("New password must be different from the current one.");
        }
    }

    static ResponseStatusException badRequest(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
