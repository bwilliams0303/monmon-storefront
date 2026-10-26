import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/admin/catalog/action-form";
import { cardClass, linkClass, statusStyles } from "@/components/admin/catalog/styles";
import { moderateReviewAction } from "@/lib/admin/reviews/actions";
import {
  countReviewsByStatus,
  listReviews,
  REVIEW_STATUSES,
  type ReviewRow,
  type ReviewStatus,
} from "@/lib/admin/reviews/service";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";

const TAB_LABELS: Record<ReviewStatus, string> = {
  pending: "Waiting for review",
  approved: "Approved",
  rejected: "Rejected",
};

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Denver" });

export default async function AdminReviewsPage(props: PageProps<"/admin/reviews">) {
  await requireAdmin("/admin/reviews");
  const raw = (await props.searchParams).status;
  const status = REVIEW_STATUSES.find((s) => s === (Array.isArray(raw) ? raw[0] : raw)) ?? "pending";

  const db = getDb();
  const [rows, counts] = await Promise.all([listReviews(db, status), countReviewsByStatus(db)]);

  return (
    <div className="max-w-3xl">
      <h1 className="heading-serif text-3xl">Reviews</h1>
      <p className="mt-2 text-ink-600">
        Only customers who bought the product can leave a review. Approve a review to show it on the
        product page.
      </p>

      <aside aria-labelledby="review-rules-heading" className={`${cardClass} mt-6`}>
        <h2 id="review-rules-heading" className="font-medium text-ink-900">
          Which reviews to approve
        </h2>
        <p className="mt-1 text-sm text-ink-900">
          Approve every honest review, good or bad. A 1-star review from a real customer should be
          approved just like a 5-star one. Only reject a review if it is spam, rude or offensive,
          shares someone&apos;s private information, or is not about the product.
        </p>
      </aside>

      <nav aria-label="Review status" className="mt-6 flex flex-wrap gap-2">
        {REVIEW_STATUSES.map((s) => (
          <Link
            key={s}
            href={s === "pending" ? "/admin/reviews" : `/admin/reviews?status=${s}`}
            aria-current={s === status ? "page" : undefined}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium ${
              s === status
                ? "border-sage-700 bg-sage-700 text-cream-100"
                : "border-line text-ink-900 hover:bg-cream-300"
            }`}
          >
            {TAB_LABELS[s]} ({counts[s]})
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="mt-8 text-ink-600">
          {status === "pending" ? "Nothing is waiting for review. You're all caught up." : "No reviews here."}
        </p>
      ) : (
        <ul className="mt-6 space-y-4">
          {rows.map((row) => (
            <ReviewCard key={row.id} row={row} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewCard({ row }: { row: ReviewRow }) {
  const actions: { to: ReviewStatus; label: string; variant: "primary" | "secondary" }[] =
    row.status === "pending"
      ? [
          { to: "approved", label: "Approve", variant: "primary" },
          { to: "rejected", label: "Reject", variant: "secondary" },
        ]
      : row.status === "approved"
        ? [{ to: "rejected", label: "Reject", variant: "secondary" }]
        : [{ to: "approved", label: "Approve", variant: "primary" }];

  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/admin/products/${row.productId}`} className={linkClass}>
          {row.productName}
        </Link>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles[row.status]}`}>
          {TAB_LABELS[row.status]}
        </span>
      </div>
      <p className="mt-2 text-sm font-medium" aria-label={`${row.rating} out of 5 stars`}>
        {"★".repeat(row.rating)}
        <span className="text-ink-600">{"★".repeat(5 - row.rating)}</span>{" "}
        <span className="text-ink-900">{row.title}</span>
      </p>
      {row.body ? <p className="mt-2 whitespace-pre-line text-sm text-ink-900">{row.body}</p> : null}
      <p className="mt-2 text-xs text-ink-600">
        {row.customerEmail} · {dateFormat.format(row.createdAt)}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {actions.map((a) => (
          <ActionForm key={a.to} action={moderateReviewAction}>
            <input type="hidden" name="reviewId" value={row.id} />
            <input type="hidden" name="status" value={a.to} />
            <SubmitButton variant={a.variant} pendingLabel="Saving...">
              {a.label}
            </SubmitButton>
          </ActionForm>
        ))}
      </div>
    </li>
  );
}
