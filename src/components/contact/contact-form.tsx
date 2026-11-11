"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { sendContactMessageAction } from "@/lib/support/actions";
import {
  CLIENT_PHOTOS_TOTAL_BYTES,
  CONTACT_TOPICS,
  LIMITS,
  MAX_PHOTOS,
  PHOTO_ACCEPT,
  REPLY_WINDOW,
} from "@/lib/support/constants";
import { EMPTY_VALUES, type ContactField } from "@/lib/support/schema";
import type { ContactState } from "@/lib/support/state";
import { preparePhoto } from "./resize-photo";
import { Turnstile } from "./turnstile";

type Props = {
  /** The signed form token for this visit (time-to-submit check). */
  token: string;
  /** Prefill from `?order=` and `?topic=`, already validated by the page. */
  defaults: { order: string; topic: string };
  /** Present only when Cloudflare Turnstile is configured. */
  turnstileSiteKey: string | null;
};

/** Remounts the form for "Send another message", keeping the sender's address and name. */
export function ContactForm(props: Props) {
  const [session, setSession] = useState({ round: 0, token: props.token, email: "", name: "" });
  return (
    <ContactFormBody
      key={session.round}
      token={session.token}
      email={session.email}
      name={session.name}
      defaults={props.defaults}
      turnstileSiteKey={props.turnstileSiteKey}
      onAnother={(token, email, name) => setSession((s) => ({ round: s.round + 1, token, email, name }))}
    />
  );
}

const fieldErrorClass = "border-l-2 border-moss pl-3 text-small text-moss";
const hintClass = "text-small text-stone";

function ContactFormBody({
  token,
  email,
  name,
  defaults,
  turnstileSiteKey,
  onAnother,
}: Omit<Props, "token"> & {
  token: string;
  email: string;
  name: string;
  onAnother: (token: string, email: string, name: string) => void;
}) {
  const initial: ContactState = {
    status: "idle",
    fieldErrors: {},
    values: { ...EMPTY_VALUES, email, name, order: defaults.order, topic: defaults.topic },
    token,
  };
  const [state, action, pending] = useActionState(sendContactMessageAction, initial);

  // Photos live in React state so they survive a failed send (the browser clears file inputs when
  // a form action finishes). The real file input is kept in step with the list.
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const input = fileInput.current;
    if (!input) return;
    const transfer = new DataTransfer();
    for (const photo of photos) transfer.items.add(photo);
    input.files = transfer.files;
  }, [photos, state]);

  useEffect(() => {
    if (state.status === "error") summary.current?.focus();
  }, [state]);

  async function addPhotos(chosen: File[]) {
    setPhotoNote(null);
    setPreparing(true);
    try {
      const room = MAX_PHOTOS - photos.length;
      if (chosen.length > room) setPhotoNote(`You can attach at most ${MAX_PHOTOS} photos.`);
      const added: File[] = [];
      for (const file of chosen.slice(0, Math.max(room, 0))) {
        const prepared = await preparePhoto(file);
        if (prepared) added.push(prepared);
        else setPhotoNote(`We couldn't read "${file.name}". Please choose a JPEG, PNG or WebP photo.`);
      }
      const next = [...photos, ...added];
      if (next.reduce((sum, file) => sum + file.size, 0) > CLIENT_PHOTOS_TOTAL_BYTES) {
        setPhotoNote("Those photos are too large together. Remove one or choose smaller photos.");
        return;
      }
      setPhotos(next);
    } finally {
      setPreparing(false);
    }
  }

  if (state.status === "sent") {
    return (
      <div role="status" className="border-l-2 border-sage bg-oat p-6 sm:p-8">
        <h2 className="heading-serif text-h3">Thanks, your message is on its way.</h2>
        <p className="mt-3 text-body text-moss">
          We sent a confirmation to <strong className="font-medium">{state.email}</strong>. We&apos;ll reply
          within {REPLY_WINDOW}.
        </p>
        <button
          type="button"
          className="btn-secondary mt-6"
          onClick={() => onAnother(state.token, state.email, "")}
        >
          Send another message
        </button>
      </div>
    );
  }

  const errors = state.fieldErrors;
  const values = state.values;
  const errorEntries = (Object.entries(errors) as [ContactField, string][]).filter(([, message]) => message);
  const photosError = photoNote ?? errors.photos;

  const describedBy = (field: ContactField, hint?: string) =>
    [hint, errors[field] ? `${field}-error` : undefined].filter(Boolean).join(" ") || undefined;
  const invalid = (field: ContactField) => (errors[field] ? true : undefined);
  const error = (field: ContactField) =>
    errors[field] ? (
      <p id={`${field}-error`} className={fieldErrorClass}>
        {errors[field]}
      </p>
    ) : null;

  return (
    <form action={action} noValidate className="space-y-6">
      <div ref={summary} tabIndex={-1} role="alert" className="outline-none">
        {state.status === "error" && state.message ? (
          <div className="border-l-2 border-moss bg-oat p-4 text-small text-moss">
            <p className="font-medium">{state.message}</p>
            {errorEntries.length > 1 || (errorEntries.length === 1 && errorEntries[0][1] !== state.message) ? (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {errorEntries.map(([field, message]) => (
                  <li key={field}>
                    <a href={`#${field}`} className="underline underline-offset-2">
                      {message}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      <input type="hidden" name="formToken" defaultValue={state.token} key={state.token} />
      {/* Honeypot: invisible to people and screen readers; bots fill it in and are ignored. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="space-y-2">
        <label htmlFor="email" className="label-caps block">
          Email (required)
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={LIMITS.emailMax}
          defaultValue={values.email}
          aria-invalid={invalid("email")}
          aria-describedby={describedBy("email", "email-hint")}
          className="input"
        />
        <p id="email-hint" className={hintClass}>
          We&apos;ll reply to this address.
        </p>
        {error("email")}
      </div>

      <div className="space-y-2">
        <label htmlFor="name" className="label-caps block">
          Name (optional)
        </label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          maxLength={LIMITS.nameMax}
          defaultValue={values.name}
          aria-invalid={invalid("name")}
          aria-describedby={describedBy("name")}
          className="input"
        />
        {error("name")}
      </div>

      <div className="space-y-2">
        <label htmlFor="topic" className="label-caps block">
          What is this about? (required)
        </label>
        <select
          // React doesn't move an uncontrolled select when defaultValue changes after an error; remounting does.
          key={values.topic}
          id="topic"
          name="topic"
          required
          defaultValue={values.topic}
          aria-invalid={invalid("topic")}
          aria-describedby={describedBy("topic")}
          className="input"
        >
          <option value="">Choose one</option>
          {CONTACT_TOPICS.map((topic) => (
            <option key={topic.value} value={topic.value}>
              {topic.label}
            </option>
          ))}
        </select>
        {error("topic")}
      </div>

      <div className="space-y-2">
        <label htmlFor="order" className="label-caps block">
          Order number (optional)
        </label>
        <input
          id="order"
          name="order"
          type="text"
          inputMode="text"
          autoComplete="off"
          maxLength={20}
          placeholder="MM-1497"
          defaultValue={values.order}
          aria-invalid={invalid("order")}
          aria-describedby={describedBy("order", "order-hint")}
          className="input"
        />
        <p id="order-hint" className={hintClass}>
          It&apos;s in your order confirmation email.
        </p>
        {error("order")}
      </div>

      <div className="space-y-2">
        <label htmlFor="subject" className="label-caps block">
          Subject (required)
        </label>
        <input
          id="subject"
          name="subject"
          type="text"
          required
          maxLength={LIMITS.subjectMax}
          defaultValue={values.subject}
          aria-invalid={invalid("subject")}
          aria-describedby={describedBy("subject")}
          className="input"
        />
        {error("subject")}
      </div>

      <div className="space-y-2">
        <label htmlFor="message" className="label-caps block">
          Message (required)
        </label>
        <textarea
          id="message"
          name="message"
          required
          rows={8}
          maxLength={LIMITS.messageMax}
          defaultValue={values.message}
          aria-invalid={invalid("message")}
          aria-describedby={describedBy("message")}
          className="input"
        />
        {error("message")}
      </div>

      <div className="space-y-2">
        <label htmlFor="photos" className="label-caps block">
          Photos (optional)
        </label>
        {/* The native file input is hard to read as something to press, so it is visually hidden and the
            Browse button opens it. It stays in the form (and keeps its label) so the photos are submitted. */}
        <input
          ref={fileInput}
          id="photos"
          name="photos"
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const chosen = Array.from(event.currentTarget.files ?? []);
            if (chosen.length > 0) void addPhotos(chosen);
          }}
          aria-invalid={photosError ? true : undefined}
          aria-describedby={["photos-hint", photosError ? "photos-error" : ""].filter(Boolean).join(" ")}
          className="sr-only"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={preparing || photos.length >= MAX_PHOTOS}
            aria-describedby={["photos-hint", photosError ? "photos-error" : ""].filter(Boolean).join(" ")}
            className="btn-secondary"
          >
            {photos.length > 0 ? "Add more photos" : "Browse photos"}
          </button>
          <span className="text-small text-moss">
            {photos.length === 0
              ? "No photos chosen"
              : `${photos.length} of ${MAX_PHOTOS} photos added`}
          </span>
        </div>
        <p id="photos-hint" className={hintClass}>
          Up to {MAX_PHOTOS} photos (JPEG, PNG or WebP). Large photos are shrunk before sending.
        </p>
        {preparing ? (
          <p role="status" className={hintClass}>
            Preparing your photo…
          </p>
        ) : null}
        {photosError ? (
          <p id="photos-error" className={fieldErrorClass}>
            {photosError}
          </p>
        ) : null}
        {photos.length > 0 ? (
          <ul className="space-y-2">
            {photos.map((photo, index) => (
              <li key={`${photo.name}-${index}`} className="flex items-center justify-between gap-3 text-small text-moss">
                <span className="min-w-0 truncate">
                  {photo.name} ({Math.max(1, Math.round(photo.size / 1024))} KB)
                </span>
                <button
                  type="button"
                  className="shrink-0 text-olive underline underline-offset-2 hover:text-olive-deep"
                  aria-label={`Remove ${photo.name}`}
                  onClick={() => {
                    setPhotoNote(null);
                    setPhotos((current) => current.filter((_, i) => i !== index));
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {turnstileSiteKey ? <Turnstile siteKey={turnstileSiteKey} resetSignal={state} /> : null}

      <div className="space-y-3">
        <button type="submit" disabled={pending || preparing} className="btn-primary w-full sm:w-auto">
          {pending ? "Sending…" : "Send"}
        </button>
        <p className={hintClass}>
          We only use your details to answer your message. See our{" "}
          <Link href="/policies/privacy" className="text-olive underline underline-offset-2 hover:text-olive-deep">
            Privacy policy
          </Link>
          .
        </p>
      </div>
    </form>
  );
}
