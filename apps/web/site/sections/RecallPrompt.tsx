import { useRef, type KeyboardEvent } from "react";
import { cn } from "../../src/lib/utils.ts";

export const DEFAULT_PROMPT = "let’s get back to that checkout thing";

/**
 * One way to ask for each task. Each is a whole sentence of two lines, like the
 * first, so the prompt keeps its shape whichever is picked.
 */
export const PHRASES = [
  { label: "the checkout", says: DEFAULT_PROMPT },
  { label: "webhook retries", says: "what’s left on the webhook retries?" },
  { label: "that offline bug", says: "where were we with that offline bug?" },
  { label: "the 429s", says: "did we ever fix those 429 errors?" },
] as const;

/**
 * The prompt, as a real field. A hidden copy of the text gives the field its
 * height, and shows the letters while the entrance types them.
 */
export function RecallPrompt({
  value,
  typed,
  onChange,
  onSubmit,
  onStepIn,
}: {
  value: string;
  /** Characters typed so far, while the entrance runs. */
  typed?: number;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onStepIn: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const typing = typed !== undefined;

  // The first thing typed should replace the example, not land inside it.
  const selectExample = () => {
    const element = field.current;
    if (value === DEFAULT_PROMPT && element?.selectionStart === element?.selectionEnd)
      element?.select();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSubmit(value);
    // On a phone the keyboard covers the answer.
    if (window.matchMedia("(pointer: coarse)").matches) field.current?.blur();
  };

  return (
    <div className="recall-prompt">
      <div className="recall-line" data-typing={typing || undefined}>
        <span className="text-highlight" aria-hidden="true">
          &gt;
        </span>
        <div className="recall-field">
          <div className="recall-copy" aria-hidden="true">
            <span className="recall-typed">{value.slice(0, typed)}</span>
            {typing && <span className="recall-caret" />}
            {value.slice(typed ?? value.length)}
            {"\u200b"}
          </div>
          <textarea
            ref={field}
            rows={1}
            maxLength={80}
            aria-label="What do you want to get back to?"
            placeholder={DEFAULT_PROMPT}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            value={value}
            onChange={(event) => onChange(event.target.value.replace(/\n/g, " "))}
            onKeyDown={onKeyDown}
            onPointerDown={onStepIn}
            onFocus={() => {
              onStepIn();
              selectExample();
            }}
            onClick={selectExample}
            onBlur={() => {
              if (!value.trim()) onSubmit(DEFAULT_PROMPT);
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Something to tap for people who would rather not type. */
export function RecallPhrases({
  value,
  onPick,
}: {
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <div
      className="recall-phrases"
      role="group"
      aria-label="Other ways to ask"
    >
      <span aria-hidden="true">Or try</span>
      {PHRASES.map(({ label, says }) => (
        <button
          key={label}
          type="button"
          aria-pressed={value === says}
          className={cn("recall-phrase t-control", value === says && "is-current")}
          onClick={() => onPick(says)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
