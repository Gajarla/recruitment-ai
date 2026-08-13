import { MessageSquarePlus, Plus, Send, X } from "lucide-react";
import { useState } from "react";
import { type InterviewQuestions } from "@/lib/tracker-api";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

type QuestionCategory = keyof InterviewQuestions;

/** One editable question column (Technical / Behavioral / Role-Specific) — each question is its
 *  own textarea (in-place edit) with a remove button; a trailing "Add question" row appends a new,
 *  blank entry that can be typed into directly, without needing the AI at all. */
function EditableQuestionGroup({
  title,
  category,
  questions,
  onChange,
}: {
  title: string;
  category: QuestionCategory;
  questions: string[];
  onChange: (category: QuestionCategory, next: string[]) => void;
}) {
  return (
    <div>
      <p className="text-eyebrow mb-2">{title}</p>
      <div className="space-y-2">
        {questions.map((q, i) => (
          <div key={i} className="flex items-start gap-1.5">
            <span className="text-xs text-muted-foreground pt-2 shrink-0">{i + 1}.</span>
            <Textarea
              value={q}
              onChange={(e) => {
                const next = [...questions];
                next[i] = e.target.value;
                onChange(category, next);
              }}
              className="min-h-0 text-sm py-1.5 resize-none"
              rows={2}
            />
            <button
              type="button"
              className="text-muted-foreground hover:text-destructive shrink-0 pt-2"
              onClick={() => onChange(category, questions.filter((_, idx) => idx !== i))}
              aria-label="Remove question"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          onClick={() => onChange(category, [...questions, ""])}
        >
          <Plus className="size-3" /> Add question
        </button>
      </div>
    </div>
  );
}

/**
 * The full editable question-bank UI: three editable columns (Technical/Behavioral/Role-Specific),
 * a Save changes button for hand-edits (no AI involved), and a chatbox-style "ask AI to update
 * these questions" box that folds a free-text instruction into the existing set. Shared by the
 * Submission detail page (candidate x position questions) and the JD Library detail page (generic
 * per-role question bank) — same editing/refine behavior either way.
 */
export function InterviewQuestionsEditor({
  questions,
  onQuestionsChange,
  onSave,
  saving,
  onRefine,
  refining,
}: {
  questions: InterviewQuestions;
  onQuestionsChange: (next: InterviewQuestions) => void;
  onSave: () => void;
  saving: boolean;
  onRefine: (instruction: string) => void;
  refining: boolean;
}) {
  const [refineInput, setRefineInput] = useState("");

  function updateCategory(category: QuestionCategory, next: string[]) {
    onQuestionsChange({ ...questions, [category]: next });
  }

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
        <EditableQuestionGroup title="Technical" category="technical" questions={questions.technical} onChange={updateCategory} />
        <EditableQuestionGroup title="Behavioral" category="behavioral" questions={questions.behavioral} onChange={updateCategory} />
        <EditableQuestionGroup title="Role-Specific" category="roleSpecific" questions={questions.roleSpecific} onChange={updateCategory} />
      </div>
      <div className="flex justify-end">
        <Button size="sm" onClick={onSave} disabled={saving}>
          {saving ? <Spinner className="size-3.5" /> : null} Save changes
        </Button>
      </div>

      <div className="pt-2 border-t border-border/60">
        <p className="text-eyebrow mb-2 flex items-center gap-1.5">
          <MessageSquarePlus className="size-3.5 text-gold" /> Ask AI to update these questions
        </p>
        <div className="flex items-start gap-2">
          <Textarea
            value={refineInput}
            onChange={(e) => setRefineInput(e.target.value)}
            placeholder='e.g. "Add a question about incident response experience" or paste a question to include…'
            rows={2}
            className="text-sm resize-none"
          />
          <Button
            size="sm"
            onClick={() => {
              onRefine(refineInput);
              setRefineInput("");
            }}
            disabled={refining || !refineInput.trim()}
          >
            {refining ? <Spinner className="size-3.5" /> : <Send className="size-3.5" />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">
          Combines your instruction with the existing questions — anything not touched by your request is kept
          as-is.
        </p>
      </div>
    </>
  );
}
