// Phrases that signal decisions, constraints, failures and requests in English.
export const EN = {
  decision: [
    /\b(let'?s|let us) (go with|use|do|implement|build|start|proceed|pick|choose|keep|take)\b/i,
    /\b(i'll|i will|we'll|we will) (go with|use|take|pick|choose|stick with|build|implement)\b/i,
    /\b(i|we) (have |had )?(decided|chose|chosen|picked|selected|approved|agreed)\b/i,
    /\b(go ahead|go with|stick with|settled on|final (choice|decision|version|plan)|that'?s the plan)\b/i,
    /\b(use|using) .{1,50} instead of\b/i,
    /\bapproved?\b/i,
    /\bour (choice|plan|approach) is\b/i,
  ],
  constraint: [
    /\b(must|have to|has to|need to|needs to|required|requirement)\b/i,
    /\b(do not|don'?t|never|avoid|must not|should not|shouldn'?t|no more than|at most|at least)\b/i,
    /\b(always|prefer|preferably|make sure|ensure|only use|only)\b/i,
    /\b(budget|deadline|limit|maximum|minimum|under \d|within \d)\b/i,
  ],
  rejected: [
    /\b(didn'?t|doesn'?t|did not|does not|won'?t|isn'?t|aren'?t|wasn'?t|can'?t|cannot) (work|help|fix|solve|apply|run|compile|load|match|use)\b/i,
    /\b(not working|stopped working|broken|failed|failure|fails)\b/i,
    /\b(error|exception|traceback|bug|crash(ed|es)?)\b/i,
    /\b(wrong|incorrect|not correct|mistake|correction|not quite|rejected|ruled out|dropped|scrapped)\b/i,
    /\bno,? (that|this|it)\b/i,
  ],
  request: [
    /\b(help me|can you|could you|please|i want|i need|i would like|i'd like|my goal|the goal|your task|your objective)\b/i,
    /\b(i am|i'm|we are|we're) (trying|building|working|making|creating|writing|learning)\b/i,
    /\b(create|build|write|make|fix|explain|plan|design|review|audit|summari[sz]e|implement)\b/i,
  ],
  reason: [/\b(because|since|so that|as it|due to|in order to|that way)\b/i],
};
