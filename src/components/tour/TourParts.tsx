import React, { useState } from 'react';
import type { TourPoint, TourRect } from './tourPosition';
import type { TourStep } from './tourSteps';

export const TOUR_FONT = 'var(--v-font-sans)';
const BRAND = 'var(--v-brand)';
const BRAND_HOVER = '#038472';
const TEXT_MUTED = 'var(--v-text-muted)';
const BORDER = 'var(--v-border)';
const EASE = 'cubic-bezier(.4,0,.2,1)';
const DIM_SHADOW = '0 0 0 9999px rgba(15, 23, 42, 0.38)';
const RING_SHADOW = `0 0 0 2px ${BRAND}, 0 0 0 7px color-mix(in srgb, var(--v-brand) 22%, transparent)`;

export const TOUR_CARD_WIDTH = 300;

/** Animations of the tour. Users who ask for reduced motion get none of them. */
export const TOUR_CSS = `
@keyframes vtour-ripple {
  0% { transform: translate(-50%, -50%) scale(0.2); opacity: 0.6; }
  70%, 100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
}
@keyframes vtour-press {
  0%, 16%, 100% { transform: scale(1); }
  8% { transform: scale(0.84); }
}
@keyframes vtour-card-in {
  from { transform: translateY(6px); }
  to { transform: none; }
}
.vtour-ripple {
  position: absolute; left: 0; top: 0; width: 34px; height: 34px; border-radius: 50%;
  background: color-mix(in srgb, var(--v-brand) 28%, transparent); border: 2px solid color-mix(in srgb, var(--v-brand) 60%, transparent);
  opacity: 0; animation: vtour-ripple 1.8s ease-out 0.75s infinite;
}
.vtour-press { transform-origin: 2px 2px; animation: vtour-press 1.8s ease-in-out 0.75s infinite; }
.vtour-card-body { animation: vtour-card-in 260ms ease-out; }
@media (prefers-reduced-motion: reduce) {
  .vtour-cursor, .vtour-spotlight, .vtour-card { transition: none !important; }
  .vtour-ripple, .vtour-press, .vtour-card-body { animation: none !important; }
}
`;

/** Dims the page except for a hole around the target; a full dim when there is no target. */
export function TourSpotlight({ rect, hasTarget, visible }: Readonly<{
  rect: TourRect;
  hasTarget: boolean;
  visible: boolean;
}>) {
  return (
    <div
      className="vtour-spotlight"
      aria-hidden="true"
      style={{
        position: 'fixed',
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        borderRadius: 10,
        boxShadow: hasTarget ? `${RING_SHADOW}, ${DIM_SHADOW}` : DIM_SHADOW,
        opacity: visible ? 1 : 0,
        transition: `top 380ms ${EASE}, left 380ms ${EASE}, width 380ms ${EASE}, height 380ms ${EASE}, opacity 220ms ease`,
      }}
    />
  );
}

/** The pointer that glides to each target and taps it. `stepKey` restarts the tap animation. */
export function TourCursor({ point, visible, stepKey }: Readonly<{
  point: TourPoint;
  visible: boolean;
  stepKey: string;
}>) {
  return (
    <div
      className="vtour-cursor"
      data-testid="product-tour-cursor"
      aria-hidden="true"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        transform: `translate(${point.left}px, ${point.top}px)`,
        opacity: visible ? 1 : 0,
        transition: 'transform 700ms cubic-bezier(.65,0,.35,1), opacity 250ms ease',
      }}
    >
      <span key={`ripple-${stepKey}`} className="vtour-ripple" />
      <svg
        key={`pointer-${stepKey}`}
        className="vtour-press"
        width="26"
        height="30"
        viewBox="0 0 26 30"
        style={{
          position: 'absolute',
          left: -2,
          top: -2,
          display: 'block',
          overflow: 'visible',
          filter: 'drop-shadow(0 3px 6px rgba(15, 23, 42, 0.35))',
        }}
      >
        <path
          d="M2 2 L2 24 L8 18.5 L12 28 L16 26.2 L12 17 L20 17 Z"
          fill={BRAND}
          stroke="#ffffff"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export interface TourCardProps {
  steps: TourStep[];
  index: number;
  position: TourPoint;
  visible: boolean;
  /** Mention the replay button on the last step. */
  showReplayHint: boolean;
  cardRef: React.Ref<HTMLDialogElement>;
  primaryButtonRef: React.Ref<HTMLButtonElement>;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/** The small card with the step's title, text and buttons. */
export function TourCard({
  steps,
  index,
  position,
  visible,
  showReplayHint,
  cardRef,
  primaryButtonRef,
  onNext,
  onBack,
  onSkip,
}: Readonly<TourCardProps>) {
  const step = steps[index];
  const isLast = index === steps.length - 1;
  const titleId = `vtour-title-${step.id}`;
  const bodyId = `vtour-body-${step.id}`;

  return (
    <dialog
      ref={cardRef}
      open
      className="vtour-card"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      data-testid="product-tour-card"
      style={{
        position: 'fixed',
        top: position.top,
        left: position.left,
        right: 'auto',
        bottom: 'auto',
        width: TOUR_CARD_WIDTH,
        boxSizing: 'border-box',
        margin: 0,
        padding: '14px 16px 12px',
        borderRadius: 'var(--v-radius-card)',
        background: 'var(--v-surface)',
        color: 'var(--v-text)',
        border: '1px solid var(--v-card-border)',
        boxShadow: '0 14px 36px rgba(15, 23, 42, 0.24)',
        pointerEvents: 'auto',
        // Hidden cards are also hidden from screen readers and the keyboard.
        visibility: visible ? 'visible' : 'hidden',
        opacity: visible ? 1 : 0,
        transition: `top 380ms ${EASE}, left 380ms ${EASE}, opacity 200ms ease, visibility 200ms`,
      }}
    >
      <div key={step.id} className="vtour-card-body" aria-live="polite">
        <div style={rowStyle}>
          <TourProgressDots steps={steps} index={index} />
          <button type="button" onClick={onSkip} style={skipButtonStyle}>
            Skip tour
          </button>
        </div>

        <h2 id={titleId} style={{ margin: '10px 0 0', fontSize: 15, fontWeight: 700, lineHeight: 1.3 }}>
          {step.title}
        </h2>
        <p id={bodyId} style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.5, color: 'var(--v-text-secondary)' }}>
          {step.body}
        </p>
        {isLast && showReplayHint && (
          <p style={{ margin: '8px 0 0', fontSize: 12, lineHeight: 1.45, color: TEXT_MUTED }}>
            You can replay this tour any time with the ? button in the bottom-left corner.
          </p>
        )}

        <div style={{ ...rowStyle, marginTop: 14 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: TEXT_MUTED }}>
            {index + 1} of {steps.length}
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            {index > 0 && (
              <button type="button" onClick={onBack} style={backButtonStyle}>
                Back
              </button>
            )}
            <TourPrimaryButton ref={primaryButtonRef} onClick={onNext} label={isLast ? 'Done' : 'Next'} />
          </div>
        </div>
      </div>
    </dialog>
  );
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const skipButtonStyle: React.CSSProperties = {
  padding: '2px 4px',
  border: 'none',
  background: 'transparent',
  color: TEXT_MUTED,
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const backButtonStyle: React.CSSProperties = {
  height: 30,
  padding: '0 12px',
  border: `1px solid ${BORDER}`,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--v-text-secondary)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

function TourPrimaryButton({ ref, onClick, label }: Readonly<{
  ref: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  label: string;
}>) {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        height: 30,
        padding: '0 16px',
        border: 'none',
        borderRadius: 6,
        background: hovered ? BRAND_HOVER : BRAND,
        color: '#ffffff',
        fontSize: 12,
        fontWeight: 700,
        cursor: 'pointer',
        fontFamily: 'inherit',
        transition: 'background 0.15s',
      }}
    >
      {label}
    </button>
  );
}

function progressDotColor(dotIndex: number, index: number): string {
  return dotIndex <= index ? BRAND : BORDER;
}

function TourProgressDots({ steps, index }: Readonly<{ steps: TourStep[]; index: number }>) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      {steps.map((step, dotIndex) => (
        <span
          key={step.id}
          style={{
            width: dotIndex === index ? 16 : 6,
            height: 6,
            borderRadius: 3,
            background: progressDotColor(dotIndex, index),
            opacity: dotIndex < index ? 0.45 : 1,
            transition: 'width 250ms ease, background 250ms ease',
          }}
        />
      ))}
    </div>
  );
}

/** The "?" button in the bottom-left corner that starts the tour again. */
export function TourReplayButton({ onClick }: Readonly<{ onClick: () => void }>) {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      title="Show the project tour"
      aria-label="Show the project tour"
      data-testid="tour-replay-button"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'fixed',
        left: 14,
        bottom: 16,
        zIndex: 31,
        width: 36,
        height: 36,
        borderRadius: '50%',
        border: `1px solid ${BORDER}`,
        background: hovered ? 'var(--v-chrome-hover)' : 'var(--v-chrome-bg)',
        color: hovered ? BRAND : 'var(--v-chrome-icon)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
        cursor: 'pointer',
        fontSize: 16,
        fontWeight: 700,
        fontFamily: TOUR_FONT,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 0.15s',
      }}
    >
      ?
    </button>
  );
}
