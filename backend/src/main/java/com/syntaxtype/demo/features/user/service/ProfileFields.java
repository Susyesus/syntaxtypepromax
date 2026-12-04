package com.syntaxtype.demo.features.user.service;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.user.entity.User;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** The checks every save of the student and teacher profile forms goes through. */
final class ProfileFields {

    private ProfileFields() {
    }

    /**
     * Only a student account has a student profile, and only a teacher account
     * a teacher one. A user can only save their own, so this matters when an
     * admin saves one for someone else from Manage Users.
     */
    static void requireRole(User user, Role role) {
        if (user.getUserRole() != role) {
            String kind = role.name().toLowerCase(Locale.ROOT);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only " + kind + " accounts have a " + kind + " profile.");
        }
    }

    /**
     * The value without surrounding spaces. A missing or blank value is a 400
     * that names the field, so a profile can never be saved with a blank name.
     */
    static String required(String value, String label) {
        if (value == null || value.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, label + " is required.");
        }
        return value.strip();
    }
}
