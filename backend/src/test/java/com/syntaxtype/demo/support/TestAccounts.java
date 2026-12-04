package com.syntaxtype.demo.support;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;

/**
 * Test accounts as they look in use. Every new teacher starts on a temporary
 * password (User's @PrePersist) and clears it in account setup, and until then the
 * API refuses nearly everything. So a teacher a test signs in as, to act as a
 * teacher, must have finished setup, or a test expecting a 403 could pass for the
 * wrong reason.
 */
public final class TestAccounts {

    private TestAccounts() {
    }

    public static User save(UserRepository users, User account) {
        return finishSetup(users, users.save(account));
    }

    public static User finishSetup(UserRepository users, User account) {
        if (account.getUserRole() != Role.TEACHER || !account.isTempPassword()) {
            return account;
        }
        account.setTempPassword(false);
        return users.save(account);
    }
}
