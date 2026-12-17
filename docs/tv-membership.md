# TV desktop membership

The standalone Pricing page keeps API top-ups separate from subscriptions. Membership is opt-in. Set `membershipResourceId` in the shared Pricing Prism resource or its desktop override to the UUID of the separate localized membership resource. Use [the test fixture](../tests/fixtures/tv-membership.json) as a shape example only. Replace example model IDs, campaign ID, dates and copy before publishing. The resource is public and contains no workspace records. Missing configuration keeps the original recharge view.

Membership banners use the TV brand gradient and contain no actions for either new or existing members. Set the campaign title to the launch headline and subtitle to the usage restrictions. The banner groups plans with identical discounts and durations from campaign terms. The banner shows the lowest eligible effective rate. Cards show each verified 1080p rate and its savings versus the official rate. The membership tab suppresses the global marketing announcement while keeping runtime notices visible. The countdown shows enrollment time remaining, independently of personal expiry. Switching to the API wallet hides the banner.

The launch fixture only includes Seedance 2.6. The seven-day discount requires its exact public model ID. The launch does not offer Unlimited. Never expand a launch to sibling models by prefix.

The model order comes from `models`. The campaign uses an inclusive start and exclusive end. An expired banner cannot revoke a workspace grant.

The desktop membership resource selects the visible tiers. Existing Unlimited media models and variants come from the shared Pricing resource for the same environment and locale. The desktop selects video, image, audio and 3D models and takes caps from the exact Ultra variant. Text models and their series discounts are hidden on Pricing. This filter has no effect on generation permissions. Campaign rows replace matching entries during the launch. These public rows never prove workspace eligibility. Subscribe opens the existing Cloud flow. The separate regular monthly capacity table uses the localized membership resource’s `outputExamples` and only the plan’s monthly media grant. Each row divides the full grant by its regular price in microdollars per second or image and rounds down. Rows are alternatives. Do not include temporary discounts, Unlimited, text grants or API recharge bonuses. Review example prices and validate supported resolutions before enabling any campaign.

The separate unit price table multiplies the media charge per second or image by the equivalent monthly payment divided by monthly media credits. Campaign prices require a valid verified quote per resolution. Set the matching `model` ID on campaign output examples so a missing quote never falls back to a regular estimate during the promotion. Other models use the regular rates. Optional `otherSpecs` add rows to the expanded price table only.

For a video-reference comparison, configure the model’s `referenceExample` with input `referenceSeconds` and output `durationSeconds`. Only quotes matching both durations are eligible. Prices are per output second. The review fixture uses 4 seconds of video input and 5 seconds of output at 16:9 and 24 fps. At 1080p this is 48,600 tokens/s × 9 s × $7.40 per million ÷ 5 output seconds. Use localized `details` for secondary parameters in the output tooltip. Wallet examples are independent.

Use resolution as the comparison label (e.g. 2K or 1080p). Retain the video-reference qualifier for Seedance. Keep other billing conditions such as aspect ratio, audio or quality in the localized details tooltip for each specification, including expanded rows. Seedream 5.0 uses the 2K example by default and also supports 1K at the same unit price.

## Cloud dependencies

- Workspace commerce catalog supplies current tier, purchasable actions, checkout prices and renewal prices. Pricing links open existing Cloud plan management. The billing service remains responsible for payment and fulfillment.
- Public pricing supplies published personal plan amounts and monthly-equivalent grants where present. For tiers absent there, the optional commerce plan field `monthlyPaygCredits` must be expressed in 10,000 credits per USD. Missing amounts stay blank.
- The workspace snapshot supplies the plan period and plan grant balance. The model-discounts endpoint supplies model discounts without expiry. These alone cannot establish campaign enrollment.
- Proposed optional snapshot fields `mediaBenefits` and `mediaQuotes` must match [the validated contract](../shared/tv-membership.ts). Do not publish customer price comparisons until verified. When fields are missing, no active campaign, personal deadline or comparison price is inferred from tier.
- A zero-cost estimate requires an exact zero quote plus `waiver_applied`, `workspace_id`, `model`, `quote_expires_at` and `max_concurrent_tasks`. Never infer free usage from a zero alone.

The desktop does not backfill grants. Before enabling the campaign, validate effective eligibility at launch in AMR, grant the discount once per applicable workspace, retain later expiries, and compare real workspace quotes with settlement.
