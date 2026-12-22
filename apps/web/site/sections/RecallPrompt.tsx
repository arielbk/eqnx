import { useRef, type KeyboardEvent } from "react";
import { cn } from "../../src/lib/utils.ts";

export const DEFAULT_PROMPT = "let’s get back to that checkout thing";

/** Other ways to ask, one for each of the other tasks. */
const PHRASES = ["webhook retries", "that offline bug", "the 429s"];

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
  engaged,
  onPick,
}: {
  value: string;
  /** The visitor has asked for something, so these stay in view. */
  engaged: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <div
      className="recall-phrases"
      role="group"
      aria-label="Other ways to ask"
      data-engaged={engaged || undefined}
    >
      {PHRASES.map((phrase) => (
        <button
          key={phrase}
          type="button"
          aria-pressed={value === phrase}
          className={cn("recall-phrase", value === phrase && "is-current")}
          onClick={() => onPick(phrase)}
        >
          {phrase}
        </button>
      ))}
    </div>
  );
}
