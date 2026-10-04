"use client";

import { Fragment, useActionState } from "react";
import { IDLE } from "@/lib/admin/catalog/parse";
import { submitReviewAction } from "@/lib/reviews/actions";
import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_TITLE_MAX } from "@/lib/reviews/schemas";

type Props = {
  productId: number;
  existing: { rating: number; title: string; body: string } | null;
};

const inputClass =
  "mt-1 block w-full rounded-md border border-neutral-400 px-3 py-2 text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";
const errorClass = "mt-1 text-sm text-red-700";

export function ReviewForm({ productId, existing }: Props) {
  const [state, formAction, pending] = useActionState(submitReviewAction, IDLE);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="mt-4 max-w-xl space-y-5">
      <input type="hidden" name="productId" value={productId} />

      <fieldset>
        <legend className="text-sm font-medium text-neutral-900">Your rating</legend>
        {/* Reversed so each checked input lights every star after it in the DOM, i.e. up to its value. */}
        <div className="mt-1 flex w-fit flex-row-reverse rounded [&>label:hover~label]:text-amber-500 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-neutral-900">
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
                className="cursor-pointer px-0.5 text-3xl leading-none text-neutral-500 peer-checked:text-amber-600 hover:text-amber-500"
              >
                <span aria-hidden="true">★</span>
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
        <label htmlFor="review-title" className="text-sm font-medium text-neutral-900">
          Title <span className="font-normal text-neutral-700">(optional)</span>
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
        <label htmlFor="review-body" className="text-sm font-medium text-neutral-900">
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

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
      >
        {pending ? "Saving..." : existing ? "Save changes" : "Submit review"}
      </button>

      {/* Both regions stay mounted so screen readers announce the text when it appears. */}
      <p role="status" className="text-sm text-green-800">
        {state.status === "error" ? null : state.message}
      </p>
      <p role="alert" className="text-sm text-red-700">
        {state.status === "error" ? state.message : null}
      </p>
    </form>
  );
}
