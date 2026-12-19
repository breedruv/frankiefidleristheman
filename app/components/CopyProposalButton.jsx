"use client";

export default function CopyProposalButton({ disabled }) {
  return (
    <button
      className="ghost-pill"
      type="submit"
      disabled={disabled}
      onClick={(event) => {
        if (!window.confirm("Replace the A/S Team Lineup for this window with your saved proposal?")) event.preventDefault();
      }}
    >
      Copy proposal to Team Lineup
    </button>
  );
}
