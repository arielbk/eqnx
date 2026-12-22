/** Puts the demo task back to where the page began. Follows a caption. */
export function StartOver({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="start-over" onClick={onClick}>
      Start over
    </button>
  );
}
