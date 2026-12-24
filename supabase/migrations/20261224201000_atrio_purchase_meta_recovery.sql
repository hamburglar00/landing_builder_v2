-- Webchat purchases only. NULL claims keep the legacy queue and all
-- WhatsApp deliveries untouched. No previous event is reclassified.
alter table public.conversions
  add column atrio_purchase_capi_claims smallint,
  add column atrio_purchase_capi_due_at timestamptz,
  add constraint conversions_atrio_purchase_schedule check (
    (atrio_purchase_capi_claims is null and atrio_purchase_capi_due_at is null)
    or (atrio_purchase_capi_claims is not null and atrio_purchase_capi_claims between 1 and 9
      and (atrio_purchase_capi_claims < 9 or atrio_purchase_capi_due_at is null))
  ) not valid;

comment on column public.conversions.atrio_purchase_capi_claims is
  'Webchat Purchase claims at dispatch, including the initial HTTP burst. NULL until a prepared dispatch.';
comment on column public.conversions.atrio_purchase_capi_due_at is
  'Recovery deadline for the current webchat Purchase claim. NULL after a final outcome or its last claim.';

-- The existing conversions_purchase_capi_retryable_created_idx covers the
-- oldest-first status/amount scan. Claims and acknowledgements use the PK.
