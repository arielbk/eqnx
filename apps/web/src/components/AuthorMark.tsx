import type { SyncDocAuthor } from "@trace/core/browser";
import { Laptop, MessageCircle } from "lucide-react";
import { ToolMark } from "./ToolMark.tsx";

/**
 * Who last changed a synced doc. A computer is known only by its name, and a
 * chat app only by the name it gave, so just Claude gets a mark of its own.
 */
export function AuthorMark({ author }: { author: SyncDocAuthor }) {
  if (author.kind === "board") return null;
  const chat = author.kind === "chat";
  const label = chat
    ? `Last changed by ${author.label}`
    : `Last changed on ${author.label}`;
  const Icon = chat ? MessageCircle : Laptop;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 self-center text-subtle"
    >
      {chat && /^claude\b/i.test(author.label) ? (
        <span aria-hidden="true" className="inline-flex">
          <ToolMark tool="claude" size={13} />
        </span>
      ) : (
        <Icon size={13} aria-hidden="true" />
      )}
    </span>
  );
}
