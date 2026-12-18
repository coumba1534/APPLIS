// Confirmation dans une petite feuille qui monte du bas (17/12/2026, à sa demande : avant, la confirmation
// remplaçait les boutons dans la carte, « l'un supprime l'autre »). Les boutons restent en place derrière.
import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useState } from 'preact/hooks';
import { BigSheet } from './BigSheet';

export function ConfirmSheet({ title, children, confirm, danger, onConfirm, onClose }: {
  title: string; children: ComponentChildren; confirm: string; danger?: boolean;
  onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Placée dans <body> (comme Se déconnecter) : certaines pages bougent, une feuille fixe s'y dessinerait dedans.
  return createPortal(
    <BigSheet compact label={title} onClose={onClose}>
      <div class="cfs">
        <h3>{title}</h3>
        <div class="cfs-tx">{children}</div>
        <button class={`btn ${danger ? 'danger-fill' : 'teal'}`} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{busy ? 'Un instant…' : confirm}</button>
        <button class="cfs-no" onClick={onClose}>Annuler</button>
      </div>
    </BigSheet>,
    document.body,
  );
}
