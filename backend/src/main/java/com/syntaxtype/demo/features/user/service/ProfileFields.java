package com.syntaxtype.demo.features.user.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** The check every field of the student and teacher profile forms goes through. */
final class ProfileFields {

    private ProfileFields() {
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
