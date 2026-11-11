"use client";

import Link from "next/link";
import { Fragment, useActionState } from "react";
import { IDLE } from "@/lib/forms/action-state";
import { submitReviewAction } from "@/lib/reviews/actions";
import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_TITLE_MAX } from "@/lib/reviews/schemas";

type Props = {
  productId: number;
  existing: { rating: number; title: string; body: string } | null;
};

const inputClass = "input mt-1 block";
const errorClass = "mt-1 text-small font-medium text-moss";

export function ReviewForm({ productId, existing }: Props) {
  const [state, formAction, pending] = useActionState(submitReviewAction, IDLE);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="mt-5 max-w-xl space-y-5">
      <input type="hidden" name="productId" value={productId} />

      <fieldset>
        <legend className="label-caps">Your rating</legend>
        {/* Reversed so each checked input fills every star after it in the DOM, i.e. up to its value.
            Empty stars are Olive outlines, so they stay visible and filled vs empty is a shape change. */}
        <div className="mt-1 flex w-fit flex-row-reverse rounded [&>label:hover~label>.star-empty]:hidden [&>label:hover~label>.star-full]:inline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-olive">
          {[5, 4, 3, 2, 1].map((value) => (
            <Fragment key={value}>
              <input
                type="radio"
                name="rating"
                id={`rating-${value}`}
                value={value}
                defaultChecked={existing?.rating === value}
                required
                aria-describedby={errors.rating ? "rating-error" : undefined}
                className="peer sr-only"
              />
              <label
                htmlFor={`rating-${value}`}
                className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center text-3xl leading-none text-olive hover:[&>.star-empty]:hidden hover:[&>.star-full]:inline peer-checked:[&>.star-empty]:hidden peer-checked:[&>.star-full]:inline"
              >
                <span aria-hidden="true" className="star-empty">
                  ☆
                </span>
                <span aria-hidden="true" className="star-full hidden">
                  ★
                </span>
                <span className="sr-only">
                  {value} {value === 1 ? "star" : "stars"}
                </span>
              </label>
            </Fragment>
          ))}
        </div>
        {errors.rating ? (
          <p id="rating-error" className={errorClass}>
            {errors.rating}
          </p>
        ) : null}
      </fieldset>

      <div>
        <label htmlFor="review-title" className="label-caps">
          Title <span className="font-normal normal-case tracking-normal">(optional)</span>
        </label>
        <input
          id="review-title"
          name="title"
          type="text"
          maxLength={REVIEW_TITLE_MAX}
          defaultValue={existing?.title ?? ""}
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={errors.title ? "review-title-error" : undefined}
          className={inputClass}
        />
        {errors.title ? (
          <p id="review-title-error" className={errorClass}>
            {errors.title}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="review-body" className="label-caps">
          Your review
        </label>
        <textarea
          id="review-body"
          name="body"
          rows={5}
          required
          minLength={REVIEW_BODY_MIN}
          maxLength={REVIEW_BODY_MAX}
          defaultValue={existing?.body ?? ""}
          aria-invalid={errors.body ? true : undefined}
          aria-describedby={errors.body ? "review-body-error" : undefined}
          className={inputClass}
        />
        {errors.body ? (
          <p id="review-body-error" className={errorClass}>
            {errors.body}
          </p>
        ) : null}
      </div>

      <p id="review-public-note" className="text-small text-stone">
        Your review and your first name will be shown publicly on this page. See our{" "}
        <Link href="/policies/terms#reviews" className="text-olive underline underline-offset-4 hover:text-olive-deep">
          review guidelines
        </Link>
        .
      </p>

      <button
        type="submit"
        disabled={pending}
        aria-describedby="review-public-note"
        className="btn-primary"
      >
        {pending ? "Saving..." : existing ? "Save changes" : "Submit review"}
      </button>

      {/* Both regions stay mounted so screen readers announce the text when it appears. */}
      <p role="status" className="text-small text-moss">
        {state.status === "error" ? null : state.message}
      </p>
      <p role="alert" className="text-small font-medium text-moss">
        {state.status === "error" ? state.message : null}
      </p>
    </form>
  );
}
