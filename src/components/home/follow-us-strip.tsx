"use client";

import { useState, useSyncExternalStore } from "react";
import { PauseIcon, PlayIcon } from "@/components/icons";

export type FollowTile = {
  key: string;
  /** Null for a labelled placeholder tile (outside production, when there are no posts). */
  post: { href: string; url400: string; url800: string; width: number; height: number } | null;
};

const noSubscription = () => () => {};
const SIZES = "(min-width: 640px) 200px, 168px";

function Tiles({ tiles, copy }: { tiles: FollowTile[]; copy: boolean }) {
  return (
    <ul
      className="follow-list"
      // The second copy only makes the loop seamless: keyboard and screen readers meet each post once.
      aria-hidden={copy ? true : undefined}
      aria-label={copy ? undefined : "Latest Instagram posts"}
    >
      {tiles.map(({ key, post }) => (
        <li key={key}>
          <figure className="photo-print pb-3.5">
            {post ? (
              <a
                href={post.href}
                target="_blank"
                rel="noopener"
                aria-label="Instagram post, opens on instagram.com"
                tabIndex={copy ? -1 : undefined}
                className="follow-link"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- Instagram photos are already stored at 400 and 800 wide */}
                <img
                  src={post.url400}
                  srcSet={`${post.url400} 400w, ${post.url800} 800w`}
                  sizes={SIZES}
                  width={post.width}
                  height={post.height}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </a>
            ) : (
              <div className="grid aspect-square place-items-center bg-photo text-small text-stone">Instagram photo</div>
            )}
          </figure>
        </li>
      ))}
    </ul>
  );
}

/**
 * A single row of upright photo prints that drifts left to right and loops (the list is drawn
 * twice and the track slides by half its width; see .follow-* in globals.css). The edges fade by a
 * transparency mask. It pauses on hover and while focus is inside, and has a 44px pause button
 * (WCAG 2.2.2). With reduced motion nothing moves: the CSS turns the row into a list you scroll
 * sideways, inside its own box, and hides the button and the second copy.
 */
export function FollowUsStrip({ tiles }: { tiles: FollowTile[] }) {
  const [paused, setPaused] = useState(false);
  // The button only does something once the page has loaded, so it is not in the server's HTML.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);

  return (
    <div className="mt-8">
      {interactive ? (
        <div className="container-page follow-pause flex justify-end">
          <button
            type="button"
            className="carousel-btn"
            aria-label={paused ? "Play Instagram photos" : "Pause Instagram photos"}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        </div>
      ) : null}
      <div className="follow-viewport">
        <div className="follow-track" data-paused={paused}>
          <Tiles tiles={tiles} copy={false} />
          <Tiles tiles={tiles} copy />
        </div>
      </div>
    </div>
  );
}
