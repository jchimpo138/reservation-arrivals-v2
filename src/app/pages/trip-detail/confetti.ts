import { Component } from '@angular/core';

const COUNT = 36;

/**
 * Bursts once from the bottom center of its positioned container when rendered.
 * Skipped automatically for users who prefer reduced motion.
 */
@Component({
  selector: 'app-confetti',
  host: { 'aria-hidden': 'true' },
  template: `
    @for (piece of pieces; track $index) {
      <i [style.--x]="piece.x" [style.--y]="piece.y"></i>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: -3rem -0.75rem;
      z-index: 2;
      overflow: hidden;
      pointer-events: none;
      container-type: size;
    }

    i {
      position: absolute;
      bottom: 4rem;
      left: 50%;
      width: 0.5rem;
      height: 0.8rem;
      border-radius: 2px;
      background: var(--brand);
      animation:
        spread 1.8s linear both,
        rise-and-fall 1.8s both;
    }

    i:nth-child(4n + 1) {
      background: #f2b53a;
    }

    i:nth-child(4n + 2) {
      background: #f0745a;
    }

    i:nth-child(4n + 3) {
      background: #9ccc8f;
    }

    i:nth-child(3n) {
      height: 0.5rem;
      animation-duration: 2.1s;
    }

    @keyframes spread {
      to {
        translate: calc(var(--x) * 50cqw);
      }
    }

    @keyframes rise-and-fall {
      from {
        transform: scale(0.3);
        animation-timing-function: ease-out;
      }
      40% {
        opacity: 1;
        transform: translateY(calc(var(--y) * -75cqh)) rotate(calc(var(--x) * 500deg));
        animation-timing-function: ease-in;
      }
      to {
        opacity: 0;
        transform: translateY(3rem) rotate(calc(var(--x) * 1000deg));
      }
    }

    @media (min-width: 60rem) {
      :host {
        /* As far as 8rem past the card, but never past the window and its scrollbar */
        inset-inline: max(-8rem, (100% - 100vw) / 2 + 0.75rem);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      :host {
        display: none;
      }
    }
  `,
})
export class Confetti {
  protected readonly pieces = Array.from({ length: COUNT }, (_, index) => {
    const angle = (Math.PI * (index + 0.5)) / COUNT;
    const power = 0.5 + 0.5 * ((index * 0.6) % 1);
    return { x: Math.cos(angle) * power, y: Math.sin(angle) * power };
  });
}
