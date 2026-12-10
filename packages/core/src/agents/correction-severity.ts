// What makes a state correction blocking (spec Q9): only these slips start a
// repair; every other correction is a note saved with the chapter and passed
// to the next chapter's settlement.
export const BLOCKING_CASES = "a wrong number in a resource ledger; wrong ownership or location of something the plot depends on; a wrong statement of what a character knows; a wrong hook status";

export const SEVERITY_LINE = `A correction is blocking only for ${BLOCKING_CASES}. Every other correction (for example a small distance in a note, or the order of two items) is a note: record it with severity "note".`;

/** What a review finding is (spec Q8/Q20): only issues start a revision. */
export const REVIEW_FINDING_CRITERIA = `issue: the text contradicts an established fact, the chapter's own text, a book rule or the chapter memo, and a reader would notice; ${BLOCKING_CASES} is always an issue. observation: anything else worth noting, including compatible readings and style alternatives. Only issues start a revision. Summarize passed checks in one line.`;
