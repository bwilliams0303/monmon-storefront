"use client";

import { useState } from "react";
import { slugify } from "@/lib/admin/catalog/slug";
import { Field } from "./action-form";
import { inputClass } from "./styles";

type Props = {
  nameLabel: string;
  initialName?: string;
  initialSlug?: string;
  /** Web address prefix shown to the admin, e.g. "/products/". */
  pathPrefix: string;
  /** Fill the web address from the name while the admin hasn't typed their own. */
  autoSlug: boolean;
};

/** Name and web address fields; the address follows the name until it is edited by hand. */
export function NameSlugFields({ nameLabel, initialName = "", initialSlug = "", pathPrefix, autoSlug }: Props) {
  const [name, setName] = useState(initialName);
  const [slug, setSlug] = useState(initialSlug);
  const [edited, setEdited] = useState(!autoSlug);

  return (
    <>
      <Field label={nameLabel} name="name">
        <input
          name="name"
          required
          maxLength={200}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (!edited) setSlug(slugify(event.target.value));
          }}
          className={inputClass}
        />
      </Field>
      <Field
        label="Web address"
        name="slug"
        hint={`Shows in the link: ${pathPrefix}${slug || "..."}. Changing it breaks old links to this page.`}
      >
        <input
          name="slug"
          maxLength={80}
          value={slug}
          onChange={(event) => {
            setEdited(true);
            setSlug(event.target.value);
          }}
          className={inputClass}
        />
      </Field>
    </>
  );
}
