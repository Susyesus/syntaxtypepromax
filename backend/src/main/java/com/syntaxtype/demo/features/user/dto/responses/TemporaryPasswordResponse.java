package com.syntaxtype.demo.features.user.dto.responses;

/** The one time a temporary password is shown: in the reply to the reset. */
public record TemporaryPasswordResponse(String temporaryPassword) {

    // The generated toString would print the password into any log line that
    // ever included this object.
    @Override
    public String toString() {
        return "TemporaryPasswordResponse[temporaryPassword=<hidden>]";
    }
}
