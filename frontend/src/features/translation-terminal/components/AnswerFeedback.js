import React from "react";
import { Alert, Box, Button, Typography } from "@mui/material";

const mono = { fontFamily: "'JetBrains Mono', monospace", fontSize: 15 };

/**
 * What the student typed, with the first wrong token marked, and the server's
 * hint (SRS T3.1 step 6). `token` holds the character offsets [start, end) in
 * the answer; start === end marks the place where something is missing.
 */
export function markedAnswer(answer, token) {
    const start = token?.start;
    const end = token?.end;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > answer.length) {
        return [{ text: answer, mark: false }];
    }
    return [
        { text: answer.slice(0, start), mark: false },
        { text: answer.slice(start, end), mark: true },
        { text: answer.slice(end), mark: false },
    ].filter((part) => part.text !== "" || part.mark);
}

export default function AnswerFeedback({ answer, text, token, onContinue }) {
    const parts = markedAnswer(answer, token);
    return (
        <Alert
            severity="warning"
            icon={false}
            sx={{ mt: 2, "& .MuiAlert-message": { width: "100%" } }}
            data-testid="answer-feedback"
        >
            <Typography variant="overline" color="text.secondary">Your answer</Typography>
            <Box component="pre" sx={{ ...mono, m: 0, mb: 1, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {answer === "" && <Box component="span" sx={{ color: "text.secondary" }}>(nothing typed) </Box>}
                {parts.map((part, i) => (part.mark ? (
                    part.text === "" ? (
                        <Box
                            key={i} component="mark" title="Something is missing here"
                            sx={{ display: "inline-block", width: "0.6em", height: "1.1em", verticalAlign: "text-bottom", bgcolor: "error.main", borderRadius: 0.5 }}
                        >
                            <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                                (missing here)
                            </Box>
                        </Box>
                    ) : (
                        <Box key={i} component="mark" sx={{ bgcolor: "error.light", color: "error.contrastText", borderRadius: 0.5, px: 0.25 }}>
                            {part.text}
                        </Box>
                    )
                ) : <span key={i}>{part.text}</span>))}
            </Box>
            <Typography sx={{ mb: 1.5 }}>{text}</Typography>
            <Button variant="contained" size="small" onClick={onContinue} autoFocus>
                Continue
            </Button>
        </Alert>
    );
}
