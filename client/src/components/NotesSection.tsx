import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, type Note } from "@/lib/api";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

function NoteItem({ note, onChanged }: { note: Note; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.note);

  const save = useMutation({
    mutationFn: () => api.updateNote(note.id, text),
    onSuccess: () => {
      setEditing(false);
      onChanged();
      toast.success("Note updated");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: () => api.deleteNote(note.id),
    onSuccess: () => {
      onChanged();
      toast.success("Note deleted");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (editing) {
    return (
      <div className="text-sm border-l-2 border-gold/50 pl-3 space-y-1.5">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-16" />
        <div className="flex gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => save.mutate()} disabled={!text.trim() || save.isPending}>
            <Check className="size-3.5" /> Save
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(false);
              setText(note.note);
            }}
          >
            <X className="size-3.5" /> Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="group text-sm border-l-2 border-gold/50 pl-3 flex items-start justify-between gap-2">
      <div>
        <p>{note.note}</p>
        <p className="text-xs text-muted-foreground">
          {note.author} · {new Date(note.created_at).toLocaleString()}
        </p>
      </div>
      <div className="hidden group-hover:flex gap-1 shrink-0">
        <button onClick={() => setEditing(true)} className="text-muted-foreground hover:text-foreground" aria-label="Edit note">
          <Pencil className="size-3.5" />
        </button>
        <button
          onClick={() => window.confirm("Delete this note?") && remove.mutate()}
          className="text-muted-foreground hover:text-destructive"
          aria-label="Delete note"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/**
 * Freeform HR notes for a candidate, optionally scoped to a specific job
 * (e.g. from a match detail view) — documents *why* a call was made,
 * alongside the AI's own reasoning.
 */
export function NotesSection({ candidateId, jobId }: { candidateId: number; jobId?: number | null }) {
  const queryClient = useQueryClient();
  const queryKey = ["notes", candidateId];
  const { data: notes } = useQuery({ queryKey, queryFn: () => api.notes(candidateId) });
  const [noteText, setNoteText] = useState("");

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: ["candidates", candidateId] });
  };

  const addNote = useMutation({
    mutationFn: () => api.addNote({ candidateId, jobId: jobId ?? null, author: "HR", note: noteText }),
    onSuccess: () => {
      setNoteText("");
      invalidate();
      toast.success("Note saved");
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div>
      <h3 className="font-display font-semibold mb-2">HR Notes</h3>
      <div className="space-y-2 mb-3">
        {!notes || notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        ) : (
          notes.map((n) => <NoteItem key={n.id} note={n} onChanged={invalidate} />)
        )}
      </div>
      <Textarea placeholder="Add a note..." value={noteText} onChange={(e) => setNoteText(e.target.value)} />
      <Button size="sm" className="mt-2" onClick={() => addNote.mutate()} disabled={!noteText.trim() || addNote.isPending}>
        Add note
      </Button>
    </div>
  );
}
