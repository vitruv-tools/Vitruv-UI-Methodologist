import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ProductTour } from '../../../components/tour/ProductTour';
import { PROJECT_TOUR_STORAGE_KEY } from '../../../components/tour/tourSteps';

const VISIBLE_RECT = { top: 100, left: 20, width: 52, height: 52, right: 72, bottom: 152, x: 20, y: 100, toJSON: () => ({}) };
const HIDDEN_RECT = { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
/** A model card in the middle of the (1024 x 768) jsdom window. */
const CENTER_RECT = { top: 300, left: 400, width: 180, height: 80, right: 580, bottom: 380, x: 400, y: 300, toJSON: () => ({}) };
/** A model card far to the right, outside the window. */
const OFFSCREEN_RECT = { top: 300, left: 3000, width: 180, height: 80, right: 3180, bottom: 380, x: 3000, y: 300, toJSON: () => ({}) };

function rectFor(element: Element): DOMRect {
  if (!(element instanceof HTMLElement)) return HIDDEN_RECT as DOMRect;
  if (element.dataset.testRect === 'center') return CENTER_RECT as DOMRect;
  if (element.dataset.testRect === 'offscreen') return OFFSCREEN_RECT as DOMRect;
  return (element.dataset.tour ? VISIBLE_RECT : HIDDEN_RECT) as DOMRect;
}

/** A metamodel box the way React Flow draws it on the canvas. */
function ModelCard({ id, at }: Readonly<{ id: string; at: 'center' | 'offscreen' }>) {
  return <div className="react-flow__node react-flow__node-ecoreFile" data-id={id} data-test-rect={at}>{id}</div>;
}

/** Draws the given tour targets as visible buttons, the way the canvas page does. */
function Targets({ ids }: Readonly<{ ids: string[] }>) {
  return (
    <div>
      {ids.map(id => (
        <button key={id} type="button" data-tour={id}>{id}</button>
      ))}
    </div>
  );
}

function renderTour(props: Partial<React.ComponentProps<typeof ProductTour>> = {}, targets: string[] = []) {
  return render(
    <>
      <Targets ids={targets} />
      <ProductTour readOnly={false} autoStart startDelayMs={0} {...props} />
    </>,
  );
}

const tourCard = () => screen.getByTestId('product-tour-card');
/** Clicks a card button once the card has faded in and can be used. */
async function clickCardButton(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
}

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });

describe('ProductTour', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return rectFor(this);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts on its own the first time and points at the first control', async () => {
    renderTour({}, ['add-meta-models']);
    expect(await screen.findByText('Start by adding meta-models')).toBeInTheDocument();
    expect(tourCard()).toHaveTextContent('1 of 6');
    await waitFor(() => expect(screen.getByTestId('product-tour-cursor')).toHaveStyle({ opacity: '1' }));
  });

  it('does not start again once the user has seen it, but can be replayed', async () => {
    localStorage.setItem(PROJECT_TOUR_STORAGE_KEY, 'done');
    renderTour({}, ['add-meta-models']);
    await settle();
    expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tour-replay-button'));
    expect(await screen.findByText('Start by adding meta-models')).toBeInTheDocument();
  });

  it('shows a step in the middle of the window when its control is not there', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByText('Start by adding meta-models');
    await clickCardButton('Next');
    expect(await screen.findByText('Connect your models')).toBeInTheDocument();
  });

  it('skips steps whose control is missing and remembers the finished tour', async () => {
    renderTour({}, ['add-meta-models', 'mode-toggle']);
    await screen.findByText('Start by adding meta-models');
    await clickCardButton('Next');
    await screen.findByText('Connect your models');
    await clickCardButton('Next');
    await screen.findByText('Switch perspectives');
    await clickCardButton('Next');

    // Check build, Publish and Share are not on the page, so the tour ends.
    await waitFor(() => expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument(), { timeout: 4000 });
    expect(localStorage.getItem(PROJECT_TOUR_STORAGE_KEY)).toBe('done');
  });

  it('moves on when the user clicks the highlighted control', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByText('Start by adding meta-models');
    // The card's buttons can be used once the tour also listens for clicks on the control.
    await screen.findByRole('button', { name: 'Next' });
    fireEvent.click(screen.getByText('add-meta-models'));
    expect(await screen.findByText('Connect your models')).toBeInTheDocument();
  });

  it('goes back a step', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByText('Start by adding meta-models');
    await clickCardButton('Next');
    await screen.findByText('Connect your models');
    await clickCardButton('Back');
    expect(await screen.findByText('Start by adding meta-models')).toBeInTheDocument();
  });

  it('ends with Escape and does not come back', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByText('Start by adding meta-models');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument());
    expect(localStorage.getItem(PROJECT_TOUR_STORAGE_KEY)).toBe('done');
  });

  it('ends with Skip tour', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByText('Start by adding meta-models');
    await clickCardButton('Skip tour');
    await waitFor(() => expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument());
    expect(localStorage.getItem(PROJECT_TOUR_STORAGE_KEY)).toBe('done');
  });

  it('gives view-only users their own shorter tour', async () => {
    renderTour({ readOnly: true }, ['mode-toggle']);
    expect(await screen.findByText('Explore the models')).toBeInTheDocument();
    expect(tourCard()).toHaveTextContent('1 of 5');
    expect(screen.queryByText('Start by adding meta-models')).not.toBeInTheDocument();
  });

  it('waits while suspended and hides the replay button', async () => {
    renderTour({ suspended: true }, ['add-meta-models']);
    await settle();
    expect(screen.queryByTestId('product-tour')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tour-replay-button')).not.toBeInTheDocument();
  });

  it('pans the canvas to a newly added model that is off screen, then points at it', async () => {
    const revealed: string[] = [];
    const onReveal = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId: string }>).detail.nodeId;
      revealed.push(nodeId);
      // The canvas pans: the box is now in the middle of the window.
      const card = document.querySelector<HTMLElement>(`[data-id="${nodeId}"]`);
      if (card) card.dataset.testRect = 'center';
    };
    globalThis.addEventListener('vitruv.revealEcoreNode', onReveal);
    try {
      render(
        <>
          <Targets ids={['add-meta-models']} />
          <ModelCard id="ecore-old" at="center" />
          <ModelCard id="ecore-new" at="offscreen" />
          <ProductTour readOnly={false} autoStart startDelayMs={0} />
        </>,
      );
      await screen.findByText('Start by adding meta-models');
      await clickCardButton('Next');

      await screen.findByRole('button', { name: 'Next' });
      expect(screen.getByText('Connect your models')).toBeInTheDocument();
      // The newest model is the one revealed, not the one that was already on screen.
      expect(revealed).toEqual(['ecore-new']);
      // The card sits beside the model (to its right), not in the middle of the window.
      await waitFor(() => expect(tourCard().style.left).toBe(`${CENTER_RECT.right + 18}px`));
    } finally {
      globalThis.removeEventListener('vitruv.revealEcoreNode', onReveal);
    }
  });

  it('does not pan when the newest model is already in view', async () => {
    const onReveal = vi.fn();
    globalThis.addEventListener('vitruv.revealEcoreNode', onReveal);
    try {
      render(
        <>
          <ModelCard id="ecore-1" at="center" />
          <ProductTour readOnly autoStart startDelayMs={0} />
        </>,
      );
      await screen.findByRole('button', { name: 'Next' });
      expect(screen.getByText('Explore the models')).toBeInTheDocument();
      expect(onReveal).not.toHaveBeenCalled();
    } finally {
      globalThis.removeEventListener('vitruv.revealEcoreNode', onReveal);
    }
  });

  it('waits while the model drawer is open', async () => {
    const { rerender } = render(
      <>
        <Targets ids={['add-meta-models']} />
        <div data-tour-blocker="model-drawer" />
        <ProductTour readOnly={false} autoStart startDelayMs={0} />
      </>,
    );
    await screen.findByText('Start by adding meta-models');
    await settle();
    expect(screen.getByTestId('product-tour')).toHaveStyle({ visibility: 'hidden' });
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();

    rerender(
      <>
        <Targets ids={['add-meta-models']} />
        <ProductTour readOnly={false} autoStart startDelayMs={0} />
      </>,
    );
    expect(await screen.findByRole('button', { name: 'Next' })).toBeInTheDocument();
    expect(screen.getByTestId('product-tour')).toHaveStyle({ visibility: 'visible' });
  });

  it('moves between steps with the arrow keys while the card has the focus', async () => {
    renderTour({}, ['add-meta-models']);
    const next = await screen.findByRole('button', { name: 'Next' });
    expect(next).toHaveFocus();
    fireEvent.keyDown(next, { key: 'ArrowRight' });
    await screen.findByText('Connect your models');
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Next' }), { key: 'ArrowLeft' });
    expect(await screen.findByText('Start by adding meta-models')).toBeInTheDocument();
  });

  it('ignores the arrow keys outside the card and Escape while typing', async () => {
    render(
      <>
        <Targets ids={['add-meta-models']} />
        <input aria-label="Model name" />
        <ProductTour readOnly={false} autoStart startDelayMs={0} />
      </>,
    );
    await screen.findByRole('button', { name: 'Next' });
    const input = screen.getByRole('textbox', { name: 'Model name' });
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    fireEvent.keyDown(input, { key: 'Escape' });
    await settle();
    expect(screen.getByText('Start by adding meta-models')).toBeInTheDocument();
  });

  it('skips a missing step on the way back too', async () => {
    // The mode toggle is there, the model cards and "Add meta-models" are not.
    renderTour({ readOnly: true }, ['mode-toggle', 'view-reaction']);
    await screen.findByText('Explore the models');
    await clickCardButton('Next');
    await screen.findByText('Switch perspectives');
    await clickCardButton('Next');
    await screen.findByText('Read the reactions');
    await clickCardButton('Back');
    expect(await screen.findByText('Switch perspectives')).toBeInTheDocument();
  });

  it('follows window resizes', async () => {
    renderTour({}, ['add-meta-models']);
    await screen.findByRole('button', { name: 'Next' });
    const originalWidth = globalThis.innerWidth;
    try {
      act(() => {
        globalThis.innerWidth = 1400;
        globalThis.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByText('Start by adding meta-models')).toBeInTheDocument();
    } finally {
      globalThis.innerWidth = originalWidth;
    }
  });
});
