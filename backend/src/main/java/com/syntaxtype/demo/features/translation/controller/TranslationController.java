package com.syntaxtype.demo.features.translation.controller;

import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerRequest;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerResponse;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.RoundView;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.ShowPromptRequest;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.ShownPrompt;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.StartRoundRequest;
import com.syntaxtype.demo.features.translation.service.TranslationBank;
import com.syntaxtype.demo.features.translation.service.TranslationRounds;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * Translation Terminal played against the server (SRS T3.1, SDD 3.1.4 and 7.3).
 *
 * The routes a player uses never return an expected answer or an accepted
 * variant: TranslationAnswersHiddenTest checks every one of them (the SRS 3.4
 * verification). Only the staff route for importing the built-in banks into
 * the Content Manager returns the answers.
 */
@RestController
@RequestMapping("/api/translation")
public class TranslationController {

    private final TranslationRounds rounds;
    private final TranslationBank bank;

    public TranslationController(TranslationRounds rounds, TranslationBank bank) {
        this.rounds = rounds;
        this.bank = bank;
    }

    @PostMapping("/attempts")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    public ResponseEntity<RoundView> start(@RequestBody StartRoundRequest request,
                                           @AuthenticationPrincipal CustomUserDetails player) {
        return ResponseEntity.ok(rounds.start(player.getUser(), request == null ? null : request.mode()));
    }

    @PostMapping("/attempts/{attemptId}/items/{position}")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    public ResponseEntity<ShownPrompt> show(@PathVariable long attemptId, @PathVariable int position,
                                            @RequestBody ShowPromptRequest request,
                                            @AuthenticationPrincipal CustomUserDetails player) {
        return ResponseEntity.ok(rounds.show(player.getUser(), attemptId, position,
                request == null ? null : request.itemId()));
    }

    @PostMapping("/attempts/{attemptId}/items/{position}/check")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER','STUDENT','USER')")
    public ResponseEntity<CheckAnswerResponse> check(@PathVariable long attemptId, @PathVariable int position,
                                                     @RequestBody CheckAnswerRequest request,
                                                     @AuthenticationPrincipal CustomUserDetails player) {
        return ResponseEntity.ok(rounds.check(player.getUser(), attemptId, position, request));
    }

    /** The built-in banks with their answers, for the Content Manager's import. Staff only. */
    @GetMapping("/built-in")
    @PreAuthorize("hasAnyRole('ADMIN','TEACHER')")
    public ResponseEntity<TranslationBank.Banks> builtIn() {
        return ResponseEntity.ok(bank.builtIn());
    }
}
