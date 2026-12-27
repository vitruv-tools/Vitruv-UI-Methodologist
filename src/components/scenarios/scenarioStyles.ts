import type React from 'react';

export const fieldLabelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--v-text-secondary)',
  minWidth: 0,
};

export const fieldStyle: React.CSSProperties = {
  padding: '7px 10px',
  border: '1.5px solid var(--v-border)',
  borderRadius: 8,
  fontSize: 13,
  fontWeight: 400,
  background: 'var(--v-input-bg)',
  color: 'var(--v-text)',
  minWidth: 0,
};

export const iconButtonStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: '1px solid var(--v-border)',
  borderRadius: 6,
  background: 'var(--v-surface)',
  color: 'var(--v-text-secondary)',
  cursor: 'pointer',
  fontSize: 13,
  padding: 0,
};

export const mutedTextStyle: React.CSSProperties = {
  fontSize: 13,
  color: 'var(--v-text-muted)',
};

export const errorBoxStyle: React.CSSProperties = {
  padding: '8px 12px',
  background: 'var(--v-danger-bg)',
  color: 'var(--v-danger-text)',
  border: '1px solid var(--v-danger-border)',
  borderRadius: 8,
  fontSize: 12.5,
  display: 'flex',
  gap: 8,
  alignItems: 'flex-start',
};

export const visuallyHiddenStyle: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};
