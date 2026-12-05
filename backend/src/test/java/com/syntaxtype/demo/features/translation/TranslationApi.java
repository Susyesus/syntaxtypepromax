package com.syntaxtype.demo.features.translation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.user.entity.User;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;

/** Calls Translation Terminal's API as a given player, for the tests. */
final class TranslationApi {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final MockMvc mockMvc;

    TranslationApi(MockMvc mockMvc) {
        this.mockMvc = mockMvc;
    }

    static RequestPostProcessor as(User user) {
        CustomUserDetails principal = new CustomUserDetails(user);
        return authentication(new UsernamePasswordAuthenticationToken(principal, "n/a", principal.getAuthorities()));
    }

    ResultActions start(User player, String mode) throws Exception {
        return post(player, "/api/translation/attempts", Map.of("mode", mode));
    }

    ResultActions show(User player, long attemptId, int position, String itemId) throws Exception {
        return post(player, "/api/translation/attempts/" + attemptId + "/items/" + position, Map.of("itemId", itemId));
    }

    ResultActions check(User player, long attemptId, int position, String itemId, String answer, boolean timedOut)
            throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("itemId", itemId);
        body.put("studentAnswer", answer);
        body.put("timedOut", timedOut);
        return post(player, "/api/translation/attempts/" + attemptId + "/items/" + position + "/check", body);
    }

    ResultActions save(User player, Map<String, Object> body) throws Exception {
        return post(player, "/api/scores/CODE_CHALLENGES", body);
    }

    static JsonNode body(ResultActions result) throws Exception {
        return JSON.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private ResultActions post(User player, String path, Object body) throws Exception {
        return mockMvc.perform(MockMvcRequestBuilders.post(path)
                .contentType("application/json")
                .content(JSON.writeValueAsString(body))
                .with(as(player)));
    }
}
