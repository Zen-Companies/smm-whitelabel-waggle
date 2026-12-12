# Zernio coverage: what Waggle uses, per Zernio feature

Last checked: **12 Dec 2026**, on `main` after pull request 212 (commit 366a18a), plus what the branch `google-listing` (task T88, Google listing edits) adds, marked as such.

**Why this file exists:** on 17 Nov Jason decided that phase 1 passes all of Zernio's features through to Waggle customers. This maps every Zernio feature family in the full catalogue (1,434 tools, in `all-seeing-eye/docs/zernio-tools-full.md`, 27 Nov) to where it stands in Waggle.

## Words used

- **In the app:** a customer can reach it. The Plan / switch column says which plan, and whether a staff switch is needed.
- **Built but off:** the code exists but customers don't see it by default (a staff switch, "Coming soon", or held).
- **Not built.**
- **Plans** (Pricing Bible, `src/features/billing/plans.ts`): Free, Solo, Team, Business. Only four things are gated by plan: auto-reply (Solo and up), flagged leads, follow-ups and team members (Team and up), plus how many accounts can connect (Free 1, Solo 3, Team 6, Business 10). Nothing else that uses Zernio is gated by plan today. Most write screens need an Owner or Admin (the `brand.settings` ability).
- **Staff switches** (`src/lib/flags/brand-switch.ts`), off by default per brand: `phone` (numbers, calls, voicemail, texting, AI receptionist) and `messaging` (RCS rich texts, iMessage). Staff → Platforms (`src/features/platforms/catalog.ts`) also sets each connection to Hidden, Coming soon or Available.
- Acronyms: **GBP / GMB**, Google Business Profile (formerly Google My Business). **SMS**, a text message. **RCS**, rich text messages. **10DLC**, the US texting registration carriers require. **SIP**, the phone-over-internet standard an AI receptionist answers on. **CRM**, customer relationship management. **MCP**, Model Context Protocol (how Claude and ChatGPT use Waggle as the "AI assistants" connector). **OAuth**, the "sign in and allow" flow.

## How this was checked

Every Zernio call goes through `src/lib/social/zernio.ts` (rule 1). It uses 138 methods of Zernio's software kit plus 9 direct routes the kit lacks. Each method was matched to its catalogue tool by name, then traced to the feature and page that uses it. The catalogue has no route text, so the match is by name and was checked by hand; a row marked "(unsure)" wasn't traced to the end.

---

## 1. Up-front tools and core posting

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Listed up front (53) | In the app (mostly) | accounts_list, accounts_get_account_health, accounts_get_all_accounts_health, accounts_get_follower_stats; analytics_get_analytics, analytics_get_best_time_to_post, analytics_get_post_timeline; comments_list_inbox_comments, comments_get_inbox_post_comments, comments_reply_to_inbox_post; messages_list_inbox_conversations, messages_get_inbox_conversation_messages, messages_send_inbox_message; media_get_media_presigned_url; posts_create, posts_edit_post, posts_retry, posts_unpublish_post, posts_delete, posts_update; validate_post, validate_media; profiles_* | `src/features/approvals/send-step.ts`, `src/features/catch-up/job.ts`, `src/features/analytics/sync.ts`, `src/features/publishing/{publish,edit,retry,posts}.ts`, `src/features/accounts/health.ts` | All plans | posts_cross_post, posts_retry_all_failed, posts_list_failed, analytics_get_daily_metrics, mentions_list_inbox_mentions |
| Posts (11) | In the app | create_post, update_post, delete_post (plus up-front edit, retry, unpublish) | `src/features/publishing/publish.ts`, `edit.ts`, `posts.ts`, `retry.ts`, `take-down.ts`; Posts tab (T59, T63, T75) | All plans. Free: 1 account, so "one post, every account" is locked (`solo-locks.ts`) | pin_post/unpin_post, set_post_comments_enabled, bulk_upload_posts, list_posts/get_post, review_post |
| Queue (6) | In the app | list/create/update_queue_slot | `src/features/publishing/queue-actions.ts`, `queue-data.ts`; `/posts/queue` (T75) | All plans | delete_queue_slot, get_next_queue_slot, preview_queue |
| Validate (2) | In the app (via the up-front validate_post and validate_media) | `POST /v1/tools/validate/post`, `/media` | `src/features/publishing/posts.ts`, `src/features/mcp/tools/post-draft.ts` (T59) | All plans | validate_post_length, validate_subreddit |
| Media (1) | In the app (via the up-front presign) | media_get_media_presigned_url | `src/features/publishing/actions.ts`, `src/features/mcp/add-photos-actions.ts` | All plans | prepare_media |
| Profiles (6) | Internal (one Zernio profile per brand) | create/delete/list_profiles | `src/features/tenants/setup.ts`, `src/features/offboarding/offboard.ts`, `src/features/alerts/platform.ts` | n/a | get_profile_limits |
| Accounts (32) | In the app (partial) | list_accounts, delete_account, get_tik_tok_creator_info, get_account (raw `GET /v1/accounts/{id}`), get_account_posts (raw `GET /v1/accounts/{id}/posts`) | `src/features/accounts/disconnect.ts`, `src/features/knowledge-base/listing-run.ts`, `src/features/catch-up/job.ts`, `src/features/publishing/publish.ts` | All plans | update_account, move_account_to_profile, business partners, HubSpot/Salesforce/Stripe/HighLevel/Slack settings, TikTok commercial music, Bluesky settings |
| Account Groups (4) | Not built | n/a | n/a | n/a | Not needed: Waggle groups accounts by brand profile |
| Account Settings (21) | Partial: read only | get_facebook_page_info (Business info facts found after connecting) | `src/features/knowledge-base/found-facts-run.ts`, `src/features/setup/profile-run.ts` (Build C) | All plans | **Instagram/Messenger ice breakers (planned in T45, not built)**, Messenger greeting, get-started button and menu, Telegram commands, update_facebook_page_info |
| Connect (118) | In the app (partial) | get_connect_url (OAuth for every social platform, Gmail/Outlook with `scopes=email,calendar`, ads), list/select_facebook_page, get_facebook_pages, get_pinterest_boards, bluesky_credentials, telegram status/complete, ads (`/v1/connect/{facebook\|linkedin\|pinterest}/ads`), open_ai_ads_credentials, shopify_with_token, word_press_with_application_password, webflow_with_site_token, whats_app_credentials, line_credentials, wechat_credentials, get_wechat_ip_whitelist | `src/features/accounts/{start-connect,actions,own-key-actions,bluesky,telegram,facebook-page-server}.ts`, `more-connections.tsx` (T59, T60, T80a/b, T81a/c) | All plans; Staff → Platforms decides what shows. Slack, X, Google Ads and Google Analytics start as Coming soon (their sign-in names Zernio); Reddit, Discord and Snapchat are blocked | GBP location pickers and creation (create/assign/select_google_business_location, list_google_business_categories), LinkedIn org select, custom connect domain, own OAuth apps (`create_o_auth_app`, the whitelabel fix), connect welcome-screen editing, YouTube playlists, Discord channel, Slack channel, WhatsApp embedded signup, Klaviyo/Attentive and similar |
| Connected Apps (2) | Not built | n/a | n/a | n/a | n/a |
| Content Retention (2) | Not built | n/a | n/a | n/a | n/a |
| Logs (1) | Staff only | list_logs | `src/features/customers/connect-logs.ts` (Staff → Customers) | Staff | n/a |
| Users (4), API Keys (4), Invites (1), Workspaces (6), Changelog (1), Support Assistant (1), Verify (3) | Internal / not customer-facing (`users_list_users` is read for the Zernio user id in connect state) | n/a | n/a | n/a | n/a |

## 2. Inbox: comments, DMs, reviews, mentions

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Comments (12) | In the app | up-front list/get/reply, hide_inbox_comment, unhide_inbox_comment, send_private_reply_to_comment | `src/features/approvals/send-step.ts`, `decisions.ts`, `actions.ts`; Inbox (T61, T62, T72) | Draft and approve on all plans; auto-send on Solo and up | like_inbox_comment/like_post, pin_inbox_comment, delete/edit_inbox_comment, set_comment_moderation |
| Messages (24) | In the app | up-front list/get/send, get_message_attachment | `src/features/approvals/send-step.ts`, `attachment-preview.ts`, `src/features/catch-up/job.ts` | As above | **set_conversation_thread_control (T44, not built)**, labels, mark_conversation_read, typing indicator, reactions, search_inbox_conversations, accept_conversation_request, create_inbox_conversation (start a DM) |
| Reviews (3) | In the app (Google Business and Facebook reviews) | list_inbox_reviews, reply_to_inbox_review | `src/features/inbox/reviews.ts`, `src/features/approvals/send-step.ts` (T61, T65) | As above | delete_inbox_review_reply |
| GMB Reviews (5, `accounts_*`) | Covered by the Reviews family (not these tools) | n/a | Same as Reviews | n/a | batch_get, delete_google_business_review_reply |
| Mentions (1) | Not built | n/a | n/a | n/a | reply_to_mention (X/IG mentions; X inbox held in T62) |
| LinkedIn Mentions (1) | Not built | n/a | n/a | n/a | n/a |
| Inbox Analytics (7) | Not built (Waggle counts its own on Today and Insights) | n/a | n/a | n/a | response time, heatmap, volume, source breakdown |
| Instagram (12) | Partial: read only | get_instagram_business_discovery (setup facts, account category) | `src/features/knowledge-base/listing-run.ts`, `src/features/setup/profile-run.ts` | All plans | story insights, tagged/mentioned media, hashtag search, publishing limit, collaborators |
| Slack (1) | Built but off (Slack is Coming soon; held for whitelabeling) | n/a | `src/features/platforms/catalog.ts` | Coming soon | list_slack_members |
| Twitter Engagement (8) | Not built | n/a | n/a | X is Coming soon (`src/lib/social/platforms.ts`: `connect: "none"`) | everything |
| Reddit Search (3) | Not built (Reddit blocked upstream) | n/a | `src/features/platforms/catalog.ts` | Blocked | everything |
| Discord (24) | Not built (connect blocked: "how Waggle learns the server") | n/a | `src/features/platforms/catalog.ts` (T60) | Blocked | everything |

## 3. Google Business Profile

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| GMB Location Details (2) | Main: read only. **This branch (T88): hours and holiday hours editable** | get (setup facts); T88: get + update with `updateMask=regularHours` / `specialHours` | `src/features/knowledge-base/listing-run.ts`; T88: `src/lib/social/google-listing.ts`, `src/features/google-listing/*` → Settings → Google listing | Every plan that can connect Google; Owner/Admin (`brand.settings`); no switch | description, phone, website, categories, service area, more hours |
| Google posts (via posts_create) | In the app | `platformSpecificData` Update / Offer / Event, buttons BOOK/ORDER/SHOP/LEARN_MORE/SIGN_UP/CALL | `src/features/publishing/google-post.ts` (Posts Round 4, 26 Nov) | All plans | n/a |
| GBP performance (analytics_get_google_business_performance) | In the app | `/v1/analytics/googlebusiness/performance` | `src/features/analytics/sync.ts` → Insights (T76) | All plans | analytics_get_google_business_search_keywords (the search terms people used) not built |
| GMB Services (2) | Main: not built. **This branch (T88): built** | get + replace the whole list (Google's own structured services are kept or removed, never invented) | as above | as above | adding from Google's structured service list |
| GMB Media (3) | Main: not built. **This branch (T88): built** | list, add from an uploaded photo (presigned link), delete | as above | as above | videos |
| GMB Attributes (3) | Main: not built. **This branch (T88): yes/no attributes built** | metadata + get + update (BOOL only) | as above | as above | multi-choice and link attributes (payments, social links) |
| GMB Place Actions (4) | Main: not built. **This branch (T88): the Book button built** | list, create, update, delete (`APPOINTMENT` / `ONLINE_APPOINTMENT`) | as above | as above | order, shop, reservation links (food and retail) |
| GMB Food Menus (2) | Not built | n/a | n/a | n/a | n/a |
| GMB Verifications (4) | Not built | n/a | n/a | n/a | n/a |

## 4. Analytics and metrics

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Analytics (42) | In the app (partial) | get_analytics (post numbers), get_analytics_dashboard, get_best_time_to_post, get_post_timeline, get_facebook_demographics, get_instagram_demographics, get_instagram_online_followers, get_google_business_performance (+ up-front get_follower_stats) | `src/features/analytics/sync.ts`, `actions.ts`; Insights tab (T74, T76) | All plans | LinkedIn/TikTok/YouTube demographics and channel insights, content decay, posting frequency, GBP search keywords, Google Analytics and Search Console reports, sync_external_posts |
| Metrics (13) | Not built | n/a | n/a | n/a | the unified metrics query layer |
| Usage (6) | Staff / billing only | get_usage (costs per profile; X usage billed at cost) | `src/features/billing/costs.ts`, `usage-charges.ts`, `usage-at-cost-card.tsx` (T86) | Staff; X usage line shows on Your plan | get_sms_usage, get_calls_usage, get_x_api_pricing |

## 5. Automations, contacts, CRM

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Comment Automations (6) | In the app | create/list/update/delete, list_comment_automation_logs | `src/features/automations/actions.ts`, `chat-actions.ts`, `post-word-store.ts`; `/automations` (T77a) | All plans; Owner/Admin | get_comment_automation |
| Automations (36) | Partial: test endpoint only | raw `POST /v1/automations/{id}/test` (dry-run check of a comment automation) | `src/features/automations/chat-store.ts`, `chat-actions.ts` | All plans | the rest of Zernio's newer automations engine (templates, approvals, backtest, runs) |
| Workflows (16) | In the app | create/list/activate/pause/delete_workflow (chat flows; links and QR codes are referral-triggered workflows) | `src/features/automations/actions.ts`, `holds-store.ts`; `/automations?kind=flows` (T77b, T77d) | All plans; Owner/Admin | update_workflow (edit means delete and make again), branches/buttons, executions, versions, trigger_workflow |
| Sequences (10) | In the app | create/list/activate/pause/delete_sequence, enroll_contacts | `src/features/automations/actions.ts`, `quiet-leads-store.ts` (T77c) | Owner-built sequences on all plans; **follow-ups for quiet leads: Team and up** (`planAllowsFollowUps`) | update_sequence, unenroll_contact, list_sequence_enrollments |
| Contacts (9) | In the app | list/create/update_contact, bulk_create_contacts | `src/features/contacts/actions.ts`, `import-consent.ts`; `/contacts/people` (T78a) | All plans; Member and up | delete_contact, get_contact_channels, contact groups, autocomplete |
| Custom Fields (6) | Not built | n/a | n/a | n/a | everything |
| CRM (9) | Not built on Zernio. Waggle's own `src/features/crm` pushes to GoHighLevel through `src/lib/ghl/client` (not Zernio) | n/a | `src/features/crm/index.ts` | Internal (Zen's own CRM sync) | Zernio crm_* (HubSpot etc.) held: "Send to my CRM" on hold, HubSpot sign-in names Zernio (T78d) |
| Broadcasts (10) | In the app (WhatsApp only) | create_broadcast, add_broadcast_recipients, send/schedule/cancel_broadcast, list_broadcasts | `src/features/contacts/broadcast-actions.ts`; `/contacts/broadcasts` (T78b) | All plans; Owner/Admin; needs a WhatsApp account | SMS/RCS broadcasts, list_broadcast_recipients, update/delete |
| Lead Gen (11) | In the app (Meta lead forms) | create_lead_form, list_lead_forms, list_leads, update_lead (+ `lead.received` webhook emails) | `src/features/contacts/lead-actions.ts`, `ad-leads-view.tsx`; `/contacts/ad-leads` (T78c, T78d) | All plans | create_test_lead, count_leads, archive_lead_form, get_lead_form |
| Tracking links (7) | Not built (Waggle draws its own QR from m.me / ig.me ref links) | n/a | n/a | n/a | click stats |

## 6. Ads

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Ad Campaigns (72) | In the app (narrow) | boost_post (Meta, LinkedIn, Pinterest), create_standalone_ad (ChatGPT ads), list_ad_campaigns, update_ad_campaign (budget), update_ad_campaign_status | `src/features/ads/{actions,boost,chatgpt}.ts`, `ads-view.tsx`; `/posts/ads` (T79a/b/c) | All plans (an ads connection needs a payment method on Zernio's side) | creating full campaigns/ad sets, Google Search/PMax, keywords, duplication, ads alerts, get_ad_campaign_details, list_ads_by_performance |
| Ad Accounts (72) | Partial | list_ad_accounts | `src/features/ads/connection.ts` | All plans | billing/finance, health, ad comments (hide/reply on ads), users |
| Ad Rules (13) | In the app | create/list/update/delete_ad_rule (safety rules) | `src/features/ads/actions.ts` | All plans | rule templates, preview, activity, alerts |
| Ad Creatives (18), Ad Audiences (8), Ad Insights (11), Ad Targeting (6), Ad Changes (6), Ad Campaign Results (12), Ad Library (1), Reach and Frequency (4) | Not built | n/a | n/a | n/a | **local services leads (ad_insights_list_local_services_leads)**, audiences (customer lists, retargeting), reach estimate, per-ad analytics |
| Messaging Ads (3) | Not built | n/a | n/a | n/a | **click-to-WhatsApp / Messenger / call ads** (`create_ctwa_ad`, `create_call_ad`); boost has a "Messages" goal only through boost_post |
| Other ad networks (Google, TikTok, Reddit, Microsoft, X) | Built but off for boosting: they connect in Settings, but boosting from Waggle isn't built | connect only | `src/features/ads/networks.ts` (`ADS_ELSEWHERE`), `src/features/platforms/catalog.ts` | Google Ads Coming soon by default | n/a |
| Product Catalogs (19) | Not built | n/a | n/a | n/a | n/a |

## 7. Website, shop, files, calendar, email

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Blogs (10) | In the app | list_blogs, list_blog_articles, create_blog_article (Shopify, WordPress, Webflow) | `src/features/blog/{actions.ts,blog-view.tsx}`; `/posts/blog` (T84a) | All plans; needs a site connected | update/delete_blog_article, get_blog_article; Wix Coming soon |
| Commerce (85) | In the app (narrow) | get_commerce_store, list_commerce_products, list_commerce_locations, change_commerce_inventory, list_commerce_orders | `src/features/shop/{shop.ts,shop-view.tsx,actions.ts}`; `/posts/shop` (T84b) | All plans; needs Shopify or WooCommerce | create/update product, prices, discounts, refunds, draft orders/invoices, customers, new-order notifications (`commerce.order.created`) |
| Products (3) | Not built | n/a | n/a | n/a | n/a |
| Files (9) | In the app (OneDrive in the composer) | list_files, download_file (raw `GET /v1/files/{id}/download`) | `src/features/publishing/onedrive.ts`, `onedrive-picker.tsx`, `actions.ts` (T84c) | All plans; needs Outlook | Google Drive picker held (it is hosted on zernio.com), upload_file |
| Calendar (10) | In the app | list_calendar_events (busy times for booking drafts; titles never read), create_calendar_event (Add to calendar from a booking request) | `src/features/calendar/{data.ts,actions.ts,calendar-today.tsx}` (T81d) | All plans; Member and up; needs Gmail or Outlook | availability/free_busy, update/delete event, RSVP, list_calendars |
| Email (37) | Partial: connect only. Mail itself flows through the inbox (`messages_*`, `message.received`) | discover_imap_settings (raw `/v1/email/imap/discover`), create_imap_account (raw `/v1/email/imap/accounts`) | `src/features/accounts/own-key-actions.ts`, `email-line-forms.tsx` (T80b, T81b/c) | All plans | send_email_message (new outbound mail), drafts, signatures, scheduled email, labels |

## 8. Phone, SMS, voice, WhatsApp, RCS, iMessage

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Phone Numbers (31) | Built but off: **behind the `phone` staff switch** (off by default) | list_phone_number_countries, search_available_phone_numbers, purchase_phone_number, list_phone_numbers, release_phone_number | `src/features/phone/{actions.ts,phone-section.tsx,numbers.ts}`; Settings → Phone (T82a) | `phone` switch; Owner/Admin | **port-in (T82d, blocked on Zernio: no profileId)**, KYC flows (deliberately unused: hosted on Zernio), stock watch |
| Calls (3) | Built but off (behind `phone`) | get_call_recording (voicemail playback); missed calls and voicemail arrive through the `call.ended` webhook. **Voicemail transcripts: held by an owner decision, not to be built for now** | `src/features/approvals/call-actions.ts`; Inbox CallCard (T82b) | `phone` | list_calls / get_call (call log), call recording (held: consent wording) |
| Voice (19) | Built but off (behind `phone`) | enable_voice_on_number (forward to Vapi/Retell/ElevenLabs SIP, voicemail, ring my phone) | `src/features/phone/voice.ts`, `actions.ts` (T82e) | `phone` | SIP trunks (deliberately not offered), outbound calls, web calls, transfer_voice_call, list_voice_calls |
| SMS (24) | Built but off (behind `phone`) | enable_sms_on_number, start_sms_registration, list_sms_registrations, verify/resend_sms_registration_otp; texts are sent as inbox replies | `src/features/phone/{registration.ts,texting-card.tsx,actions.ts}` (T82c) | `phone` | send_sms (outbound text not in reply to a customer), opt-out list, sender IDs, registration appeal |
| Branded Calling (17) | Not built (held: the carrier letter names Zernio, T82 decisions) | n/a | `docs/tasks.md` T82 | n/a | everything |
| RCS (13) | Built but off: **behind the `messaging` staff switch** | create/list/update_rcs_agent, upload_rcs_asset, add/remove_rcs_test_device, request_rcs_agent_launch; messages go through the inbox | `src/features/messaging/{rcs.ts,launch.ts,actions.ts,messaging-section.tsx}`; Settings → Messaging (T83a/b/d) | `messaging`; Owner/Admin | send_rcs_message (outbound), deactivate, capabilities |
| iMessage (20) | Built but off (behind `messaging`) | list_imessage_available_numbers, order/update/cancel_imessage_sender, list_imessage_sender_orders | `src/features/messaging/imessage.ts`, `actions.ts` (T83c/d) | `messaging` ($200 a month) | groups, sandbox contacts, opt-in link API (Waggle builds its own `imessage:` link) |
| WhatsApp (49) | In the app (partial) | get_whats_app_templates, create_whats_app_template; sending goes through the inbox and broadcasts | `src/features/whatsapp/{templates.ts,templates-section.tsx}` → Settings → WhatsApp; `src/features/approvals/whatsapp-window.ts` (T67) | All plans; needs a WhatsApp account | business profile (photo, about), display name, groups, catalogs/commerce, block users, template edit/delete, conversational automation (ice breakers) |
| WhatsApp connect | In the app | hosted connect via get_connect_url; own Meta keys via connect_whats_app_credentials | `src/features/accounts/own-key-actions.ts` (T80a) | All plans | embedded signup |
| WhatsApp Phone Numbers (17) | Not built (Phone buys with `connectWhatsapp: false`) | n/a | `src/features/phone/actions.ts` | n/a | buying a WhatsApp-ready number from Zernio |
| WhatsApp Calling (16) | Not built | n/a | n/a | n/a | everything |
| WhatsApp Flows (15) | Not built | n/a | n/a | n/a | WhatsApp forms (booking, quote request) |
| WhatsApp Templates (1), WhatsApp Sandbox (3) | Not built | n/a | n/a | n/a | library templates |

## 9. Conversions, creators, money, platform

| Family (tools) | Status | What Waggle uses | Where | Plan / switch | Notable gaps |
|---|---|---|---|---|---|
| Conversions (58), Conversion Audit (6), Tracking Tags (22) | Not built for customers. `src/features/ad-tracking` is Waggle's own marketing pixels for its own sign-ups and makes no Zernio calls | n/a | `src/features/ad-tracking/index.ts` | n/a | Conversion API for the customer's own ads (lead → booked → paid) |
| Creator Campaigns (43), Creator Portal (14) | Not built: **held (T85)** until Zernio answers on whitelabeling its creator pages and emails | n/a | `docs/tasks.md` T85 | n/a | everything |
| Business Agent (55) | Not built (Waggle is its own AI receptionist: Jev classifier + LLM drafts) | n/a | n/a | n/a | n/a (overlaps Waggle's core) |
| Treasury (19), Ledger (2) | Not built (Waggle bills through Stripe, `src/features/billing`) | n/a | n/a | n/a | n/a |
| Webhooks (7) | Receiving only: `/api/webhooks/zernio` verifies, dedupes, stores; the subscription is set by hand in Zernio's dashboard (tasks note "tick `lead.received`" etc.) | none of the webhooks_* tools | `src/app/api/webhooks/zernio/route.ts`, `src/features/inbox/zernio-events.ts` | Internal | test_webhook, get_webhook_logs, redeliver_webhook_event (useful for ops) |

---

## Phone: do number, call and text costs reach the brand's bill? (12 Dec)

**Mostly, but only at renewal, and texting registration fees never do.** So Phone should stay behind the staff switch until the gaps below are closed. Nothing was changed.

- Zernio reports spending per brand profile in dollars by family. Waggle reads all of them per brand (`getUsageCost`, `src/lib/social/zernio.ts`) and passes them through **at cost** as one Stripe invoice item per brand on the **renewal invoice** (`src/features/billing/usage-charges.ts`, `usage-at-cost.ts`). The owner sees "Phone numbers", "Calls" and "Texts" lines in Your plan → Usage at cost.
- **Reaches the bill:** number rent, incoming call minutes, forwarding ("Ring my phone"), voicemail, Zernio's part of the AI receptionist, and texts.
- **Doesn't reach the bill:** the **10DLC texting registration fees** (Zernio reports them on no profile, so they stay on our Zernio account, though the form tells the owner "$4–$20 a month"). Also the AI service's own bill (Vapi, Retell, ElevenLabs), which is the owner's own account by design.
- **When charging happens:** only on a monthly renewal invoice still in draft, or when a trial is cancelled. So Free organizations are never charged, yearly plans wait a year, a paid plan cancelled mid-month isn't charged its usage, and an invoice Stripe finalized too early is marked "missed" with nothing charged.
- **Nothing stops spend before payment:** no plan check, no saved-card check before buying a number, no spending cap. Once a number exists, turning the switch off doesn't stop calls and texts costing money.

**What's missing before a paying customer can turn Phone on in their own Settings:**
1. A plan rule (for example: a live paid plan, billed monthly), replacing the staff switch as the gate.
2. A saved-card check and a confirm line before buying a number.
3. Charging number rent when it starts (not up to a month later), a final usage charge when a paid plan is cancelled, monthly usage charges for yearly plans, and billing "missed" invoices separately.
4. Recording and charging 10DLC fees per brand ourselves.
5. A per-brand spending cap with warnings (like the AI spend cap).
6. Releasing the number and stopping texting and its registration when a customer cancels or stops paying.
7. Keeping our Zernio account funded so one brand's purchase can't block everyone; deciding whether to pass Zernio's tax on.

Full notes with file and line references: the hand-over note `phone-billing.md` in this session group's shared notes folder.

---

## Gaps worth building, ranked for local service businesses

For trades, cleaners, trainers, pool services and auto detailers, where the job starts on Google, a call or a text:

1. **Google listing edits** (hours, holiday hours, services, photos, yes/no facts, the Book button). **Built on this branch (T88), pull request open, not merged.** Wrong holiday hours lose calls the same day; job photos and a service list drive "near me" searches.
2. **Ask customers for reviews.** Not built. The listing's "write a review" link is already read (`location.reviewUrl`, T88); send it by text, WhatsApp or email after a job (from the inbox or a "job done" button), with a QR code. Reviews are the biggest local ranking factor.
3. **Phone for paying customers without staff** (see the Phone answer above): closes the 7 gaps, then a Settings switch with Jason's plan rules.
4. **Outbound texts and text broadcasts** (`sms_send_sms`, SMS broadcasts): appointment reminders, "on my way", "we're in your area Tuesday" for route businesses (pool, lawn, cleaning).
5. **Google Local Services leads** (`ad_insights_list_local_services_leads`): the main paid channel for plumbers, cleaners and detailers; those leads would land in the same inbox.
6. **Click-to-WhatsApp, Messenger and call ads** (Messaging Ads): for trades the conversion is a conversation or a call, which Waggle already answers.
7. **Real calendar availability and booking changes** (free/busy, update and delete events): let Waggle offer open slots and move bookings, not just add one event.
8. **Call log** (`calls_list_calls`): every answered and missed call in one place; today only missed calls and voicemails appear. Voicemail transcripts stay **held by an owner decision**.
9. **WhatsApp Flows**: a quote or booking form inside the chat (address, size, photos).
10. **Instagram and Messenger starter questions** (planned as T45): "Get a quote", "Prices", "Hours".
11. **Custom fields on contacts**: service address, vehicle, pool size, training goal.
12. **Conversions back to Meta** (Conversions API): report booked jobs so small ad budgets optimize for customers, not clicks.
13. **Google listing: description, phone, website, service area, and adding Google's own structured services**: the next slice after T88.
14. **WhatsApp business profile** (hours, address, logo).
15. **Shop order alerts and discount codes** (Commerce writes): for businesses that sell packages or gift cards.
