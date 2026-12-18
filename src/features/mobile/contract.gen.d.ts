/* eslint-disable */
// Written by `pnpm mobile:contract` in the website's repo. Don't edit it here.

export type Contract = {
  "account.savePhoneAfterSignup": {
    input: { phone: string; phoneCountry: string; smsConsent?: "on" };
    output: { message?: string; saved?: number };
  };
  "accounts.checkFinishedElsewhere": {
    input: { platform: "facebook" | "instagram" | "tiktok" };
    output: { connected: boolean; onComputer: boolean };
  };
  "accounts.checkTelegram": {
    input: { code: string };
    output:
      | { status: "connected"; username: null | string }
      | { status: "expired" }
      | { status: "foreign" }
      | { status: "pending" };
  };
  "accounts.giveConnectReason": {
    input: {
      attemptId: string;
      note?: string;
      reason: "closed" | "couldnt_log_in" | "error" | "no_business_account" | "other";
    };
    output: { ok: boolean };
  };
  "accounts.reportConnectCameBack": {
    input: { platform: string };
    output: null | { attemptId: string; awayMs: number; platform: string };
  };
  "accounts.sendFinishLink": {
    input: { attemptId?: null | string; platform: "facebook" | "instagram" | "tiktok" };
    output: { email: string; ok: true };
  };
  "accounts.startConnect": {
    input: { noteSeen?: boolean; platform: string };
    output:
      | { kind: "connected" }
      | {
          kind: "note";
          note: { access: string; after?: string; platform: string; youllSee: null | string };
        }
      | { kind: "open"; url: string }
      | { kind: "upgrade" };
  };
  "accounts.startTelegram": {
    input: { [key: string]: never };
    output:
      { botUsername: string; code: string; expiresAt: string; kind: "code" } | { kind: "upgrade" };
  };
  "accounts.traceConnectReturn": { input: { error: string; platform: string }; output: null };
  "alerts.fetchUnreadCount": { input: { [key: string]: never }; output: number };
  "approvals.attachmentPreviewUrl": {
    input: { index: number; itemId: string };
    output: { url: null | string };
  };
  "approvals.decideDraft": {
    input: {
      body?: string;
      draftId: string;
      intent: "approve" | "reject";
      itemId: string;
      replyVia?: "dm" | "public";
    };
    output: {
      approved?: { at: string };
      first?: { nextHref: string; spaced: null | string; title: string; usage: string };
      rejected?: boolean;
    };
  };
  "approvals.hideSpamAction": {
    input: { itemId: string };
    output: { outcome?: "gone" | "hidden" | "not_spam" | "unhidden" };
  };
  "approvals.ignorePersonAction": { input: { itemId: string }; output: { ok: true } };
  "approvals.loadInboxItem": {
    input: { itemId: string };
    output:
      | {
          answers: number;
          canAnswer: boolean;
          card:
            | "approval"
            | "automated"
            | "call"
            | "dm-reply"
            | "draft-on-open"
            | "held"
            | "review"
            | "sent"
            | "spam"
            | "spam-comment"
            | "whatsapp-window";
          chip:
            | "Couldn't read"
            | "Couldn't send"
            | "For you"
            | "Missed call"
            | "No reply written"
            | "Not in your answers"
            | "Not sure what they want"
            | "Sent a photo"
            | "Upset customer"
            | "Voicemail"
            | "Wants to buy or book"
            | null;
          context: null | {
            activity: { at: string; text: string }[];
            customer: {
              firstSeenAt: string;
              kind: "call" | "comment" | "dm" | "review";
              messages: number;
              name: string;
              platform: string;
            };
            lead: null | {
              contact: null | string;
              id: string;
              name: null | string;
              request: null | string;
            };
          };
          draftReason: null | { tag: string; urgent: boolean; why: string };
          elsewhere: null;
          email: boolean;
          groupKey: null | string;
          item: {
            accountActive?: boolean;
            answeredOnPlatformAt?: null | string;
            attachments?: { originalType?: string; type: string }[];
            attempts: number;
            authorName: null | string;
            call?: null | { durationSeconds: number; voicemail: boolean };
            category: null | string;
            classifierUsed: null | string;
            confidence: null | number;
            dmRepliesLeft?: null | number;
            dmWindowClosesAt: null | string;
            draft: null | {
              body: string;
              decidedByOwner: boolean;
              editedBody: null | string;
              facts: string[];
              id: string;
              needsHuman: boolean;
              needsHumanReason: null | string;
              replyVia: "dm" | "public";
              sentAt: null | string;
              status: string;
            };
            hiddenOnPlatformAt: null | string;
            ignoredPerson?: boolean;
            itemId: string;
            kind: "call" | "comment" | "dm" | "review";
            permalink: null | string;
            platform: string;
            receivedAt: string;
            reviewRating?: null | number;
            reviewRecommends: boolean | null;
            status: string;
            subject?: null | string;
            text: string;
          };
          newCount: number;
          newSince: null | string;
          person: null | { canIgnore: boolean; ignoredAt: null | string };
          preview: null | number;
          reason: null | string;
          replyMax: number;
          tab: "answered" | "for_you" | "ignored";
          thread: {
            at: string;
            attachments?: { originalType?: string; type: string }[];
            by?: "auto" | "you";
            from: "business" | "customer";
            itemId: string;
            key: string;
            post?: null | { caption: null | string; permalink: null | string };
            subject?: null | string;
            text: string;
          }[];
          undoMs: number;
        }
      | { elsewhere: { brandId: string; brandName: string } };
  };
  "approvals.loadInboxList": {
    input: { by?: "all" | "approved" | "auto" | "wrote"; tab: "answered" | "for_you" | "ignored" };
    output: {
      activity: {
        at: string;
        authorName: null | string;
        itemId: string;
        kind: "call" | "comment" | "dm" | "review";
        text: string;
        what: "answered" | "ignored";
      }[];
      allowance: null | string;
      answeredFilters:
        { count: number; key: "all" | "approved" | "auto" | "wrote"; label: string }[] | null;
      by: "all" | "approved" | "auto" | "wrote";
      canConnect: boolean;
      connectHref: string;
      countdown: null | { refreshAt: null | string; text: string; urgent: boolean };
      empty: "caught-up" | "connect" | "no-replies" | "nothing-hidden" | null;
      emptyLine: null | string;
      headline: string;
      nextPost: null | { id: string; platforms: number; scheduledFor: string; title: string };
      paused: boolean;
      rows: {
        at: string;
        closingSoon: boolean;
        count: null | string;
        countNew: boolean;
        groupKey: string;
        heading: null | { count: number; label: string };
        itemId: string;
        kind: "call" | "comment" | "dm" | "review";
        left: null | string;
        name: string;
        needs: boolean;
        note: string;
        platform: string;
        state: "attention" | "busy" | "needs" | "off" | "waiting" | "working";
        subject: null | string;
        words: string;
      }[];
      tab: "answered" | "for_you" | "ignored";
      tabs: { count: number; key: "answered" | "for_you" | "ignored"; label: string }[];
      todayLine: string;
    };
  };
  "approvals.markConversationSeen": { input: { itemId: string }; output: null };
  "approvals.markHandledAction": {
    input: { asSpam?: "1"; itemId: string };
    output: {
      approved?: { at: string };
      first?: { nextHref: string; spaced: null | string; title: string; usage: string };
      rejected?: boolean;
    };
  };
  "approvals.notSpamAction": {
    input: { itemId: string };
    output: { outcome?: "gone" | "hidden" | "not_spam" | "unhidden" };
  };
  "approvals.ownerReplyAction": {
    input: { body: string; itemId: string };
    output: { sent?: { at: string } };
  };
  "approvals.replyPubliclyAction": {
    input: { itemId: string };
    output: {
      approved?: { at: string };
      first?: { nextHref: string; spaced: null | string; title: string; usage: string };
      rejected?: boolean;
    };
  };
  "approvals.retryItemAction": {
    input: { itemId: string };
    output: {
      approved?: { at: string };
      first?: { nextHref: string; spaced: null | string; title: string; usage: string };
      rejected?: boolean;
      retried?: boolean;
    };
  };
  "approvals.sendAllReadyAction": {
    input: { pairs: { draftId: string; itemId: string }[] };
    output: { sent?: number; skipped?: number };
  };
  "approvals.sendingProgressAction": {
    input: { [key: string]: never };
    output: null | { current: number; queued: number; sent: number; total: number };
  };
  "approvals.undoApprovalAction": {
    input: { draftId: string; itemId: string };
    output: {
      approved?: { at: string };
      first?: { nextHref: string; spaced: null | string; title: string; usage: string };
      rejected?: boolean;
    };
  };
  "approvals.unhideAction": {
    input: { itemId: string };
    output: { outcome?: "gone" | "hidden" | "not_spam" | "unhidden" };
  };
  "approvals.unignorePersonAction": {
    input: { from: "conversation" | "settings" | "undo"; itemId: string };
    output: { ok: true };
  };
  "approvals.voicemailUrlAction": { input: { itemId: string }; output: { url?: string } };
  "auth.afterSignIn": {
    input: { invite?: string };
    output: { joined: boolean; organizationId: string };
  };
  "automations.decideSuggestionsAction": {
    input: {
      accountId: string;
      decision: "not_now" | "on";
      picks: {
        kind: "book" | "giveaway" | "info" | "menu" | "quote" | "shop" | "story_thanks" | "view";
        message: string;
      }[];
    };
    output: { ok: false } | { ok: true; on: number };
  };
  "catch-up.dismissCatchUp": { input: { id: string }; output: null };
  "catch-up.dismissTopQuestionsNotice": { input: { id: string }; output: null };
  "catch-up.draftPulledItem": {
    input: { itemId: string };
    output:
      | { outcome: "drafted"; status: string }
      | { outcome: "not_waiting" }
      | { outcome: "queued" }
      | { outcome: "failed" | "not_allowed" };
  };
  "catch-up.loadMissed": {
    input: { [key: string]: never };
    output: {
      messages: {
        age: string;
        id: string;
        platform: string;
        receivedAt: string;
        senderName: null | string;
        text: string;
      }[];
      title: string;
      where: string;
    };
  };
  "catch-up.redraftPulledItem": {
    input: { itemId: string };
    output:
      | { outcome: "drafted"; status: string }
      | { outcome: "not_waiting" }
      | { outcome: "queued" }
      | { outcome: "failed" | "not_allowed" };
  };
  "contacts.addContact": {
    input: {
      consent?: "yes";
      countryCode?: string;
      email?: string;
      name: string;
      phone?: string;
      tags?: string;
    };
    output: { savedAt: number };
  };
  "day.addAiAnswer": {
    input: { text: string };
    output:
      | { id: string; ok: true }
      | { ok: false; reason: "failed" | "full" | "limit" | "link" | "size" | "thin" | "type" };
  };
  "day.addFiles": {
    input: { files: { name: string; size: number; type: string }[]; kind: "file" | "photos" };
    output:
      | { id: string; ok: true; uploads: { path: string; token: string }[] }
      | { ok: false; reason: "failed" | "full" | "limit" | "link" | "size" | "thin" | "type" };
  };
  "day.addTyped": {
    input: { text: string };
    output:
      | { id: string; ok: true }
      | { ok: false; reason: "failed" | "full" | "limit" | "link" | "size" | "thin" | "type" };
  };
  "day.askInDay": {
    input: { history: { from: "business" | "customer"; text: string }[]; question: string };
    output: { ok: false; reason: "failed" } | { ok: true; reply: string };
  };
  "day.copyDayPhoto": { input: { [key: string]: never }; output: { url: string } };
  "day.dayConnectTapped": {
    input: {
      platform:
        | "bluesky"
        | "discord"
        | "facebook"
        | "google"
        | "googlebusiness"
        | "imap"
        | "imessage"
        | "instagram"
        | "line"
        | "linkedin"
        | "microsoft"
        | "phone"
        | "pinterest"
        | "rcs"
        | "reddit"
        | "sms"
        | "snapchat"
        | "telegram"
        | "threads"
        | "tiktok"
        | "twitter"
        | "whatsapp"
        | "youtube";
    };
    output: null;
  };
  "day.dayShown": { input: { lines: number; seconds: number }; output: null };
  "day.emailDay": {
    input: { [key: string]: never };
    output: { email: string; ok: true } | { ok: false; reason: "failed" | "limit" };
  };
  "day.filesUploaded": { input: { id: string }; output: { ok: boolean } };
  "day.fixFinding": { input: { ref: string; value: string }; output: { ok: boolean } };
  "day.loadDay": {
    input: { [key: string]: never };
    output: null | {
      conflicts: {
        about: null | string;
        key: string;
        kind: "hours" | "price";
        options: { factId: string; label: string }[];
      }[];
      day: null | {
        lines: {
          approved: boolean;
          channel: "comment" | "message" | "post";
          checkFirst: boolean;
          id: string;
          needsOwner: boolean;
          photo: null | string;
          question: string;
          reply: null | string;
          sent: boolean;
          slot: "afternoon" | "evening" | "midday" | "morning" | "night";
          state: "failed" | "ready" | "waiting" | "writing";
          told: null | string;
        }[];
        stale: boolean;
        weekday: number;
      };
      findings: { ref: string; rest: string; strong: string; value: string }[];
      kind: null | string;
      name: null | string;
      things: {
        id: string;
        items: number;
        kind: "ai" | "file" | "link" | "photos" | "words";
        label: string;
        old: boolean;
        state: "failed" | "read" | "reading" | "uploading";
        thumbs: string[];
      }[];
    };
  };
  "day.loadDayPage": {
    input: { [key: string]: never };
    output: {
      ai: { max: number; prompt: string };
      initial: {
        conflicts: {
          about: null | string;
          key: string;
          kind: "hours" | "price";
          options: { factId: string; label: string }[];
        }[];
        day: null | {
          lines: {
            approved: boolean;
            channel: "comment" | "message" | "post";
            checkFirst: boolean;
            id: string;
            needsOwner: boolean;
            photo: null | string;
            question: string;
            reply: null | string;
            sent: boolean;
            slot: "afternoon" | "evening" | "midday" | "morning" | "night";
            state: "failed" | "ready" | "waiting" | "writing";
            told: null | string;
          }[];
          stale: boolean;
          weekday: number;
        };
        findings: { ref: string; rest: string; strong: string; value: string }[];
        kind: null | string;
        name: null | string;
        things: {
          id: string;
          items: number;
          kind: "ai" | "file" | "link" | "photos" | "words";
          label: string;
          old: boolean;
          state: "failed" | "read" | "reading" | "uploading";
          thumbs: string[];
        }[];
      };
    };
  };
  "day.removeThing": { input: { id: string }; output: { ok: boolean } };
  "day.savePost": {
    input: { approve?: boolean; id: string; text?: string };
    output: { ok: boolean };
  };
  "day.sendLine": { input: { id: string }; output: { ok: boolean } };
  "day.settle": { input: { factId: string; key: string }; output: { ok: boolean } };
  "day.startDay": {
    input: { weekday: number };
    output:
      | {
          day: {
            conflicts: {
              about: null | string;
              key: string;
              kind: "hours" | "price";
              options: { factId: string; label: string }[];
            }[];
            day: null | {
              lines: {
                approved: boolean;
                channel: "comment" | "message" | "post";
                checkFirst: boolean;
                id: string;
                needsOwner: boolean;
                photo: null | string;
                question: string;
                reply: null | string;
                sent: boolean;
                slot: "afternoon" | "evening" | "midday" | "morning" | "night";
                state: "failed" | "ready" | "waiting" | "writing";
                told: null | string;
              }[];
              stale: boolean;
              weekday: number;
            };
            findings: { ref: string; rest: string; strong: string; value: string }[];
            kind: null | string;
            name: null | string;
            things: {
              id: string;
              items: number;
              kind: "ai" | "file" | "link" | "photos" | "words";
              label: string;
              old: boolean;
              state: "failed" | "read" | "reading" | "uploading";
              thumbs: string[];
            }[];
          };
          ok: true;
        }
      | { ok: false; reason: "conflict" | "failed" | "limit" | "reading" | "thin" };
  };
  "day.teachLine": { input: { answer: string; id: string }; output: { ok: boolean } };
  "day.writeDayLine": { input: { id: string }; output: { ok: boolean } };
  "feedback.sendFeedback": {
    input: {
      contactOk?: "on";
      followUp?: string;
      message: string;
      path?: string;
      type?: "idea" | "love" | "problem" | "question";
    };
    output: { earlier?: { at: string; id: string; line: string }[]; sentAt?: number };
  };
  "idle.dismissIdleNotice": { input: { [key: string]: never }; output: null };
  "knowledge-base.addWebsiteAction": { input: { url: string }; output: { ok: true } };
  "knowledge-base.answerListingAction": {
    input:
      { answer: "yes"; placeId: string } | { answer: "none_of_these" | "not_me" | "not_on_google" };
    output: { ok: true };
  };
  "knowledge-base.noWebsiteAction": { input: { [key: string]: never }; output: { ok: true } };
  "knowledge-base.searchAgainAction": {
    input: { city: string; name: string };
    output: { found: boolean; ok: true };
  };
  "orgs.loadPendingInvites": {
    input: { [key: string]: never };
    output: { invites: { id: string; orgName: string; organizationId: string }[] };
  };
  "orgs.respondToInvite": { input: { intent: "decline" | "join"; inviteId: string }; output: null };
  "publishing.preparePhotoUpload": {
    input: { platforms: string[]; size: number; type: "image/jpeg" | "image/png" | "image/webp" };
    output: { publicUrl: string; uploadUrl: string };
  };
  "publishing.prepareVideoUpload": {
    input: { size: number; type: string };
    output: { publicUrl: string; uploadUrl: string };
  };
  "setup.answerWaitingMessage": {
    input: { facts: string; itemId: string };
    output: {
      queued?: boolean;
      reply?: { body: string; draftId: string };
      stillNeedsYou?: boolean;
    };
  };
  "setup.askMeInstead": { input: { entryId: string }; output: {} };
  "setup.carryOnWithCommentsAction": { input: { [key: string]: never }; output: {} };
  "setup.checkMessagesAgainAction": {
    input: { [key: string]: never };
    output: { state: "off" | "started" };
  };
  "setup.checkReply": {
    input: { itemId: string };
    output: { needsYou: true } | { reply: { body: string; draftId: string } } | { writing: true };
  };
  "setup.chooseTeachWay": {
    input: { from?: "setup" | "teach"; then?: "paste"; way: "ai" | "questions" };
    output: null;
  };
  "setup.clearStartPathAction": { input: { [key: string]: never }; output: { ok: boolean } };
  "setup.confirmAiSetup": {
    input: { itemIds: string[]; pricesTicked: string[] };
    output: {
      next:
        | { params: { path: string }; route: "unknown" }
        | {
            params: { [key: string]: string };
            route:
              | "brand-closed"
              | "connect"
              | "onboarding/answer"
              | "onboarding/connected"
              | "onboarding/day"
              | "onboarding/first-post"
              | "onboarding/next-account"
              | "onboarding/next-posts"
              | "onboarding/scheduled"
              | "onboarding/setup"
              | "onboarding/waiting"
              | "phone"
              | "plan-needed"
              | "tabs/contacts"
              | "tabs/inbox"
              | "tabs/more"
              | "tabs/teach"
              | "tabs/today";
          };
    };
  };
  "setup.copyPagePhotoAction": { input: { postId: string }; output: { url: string } };
  "setup.current": {
    input: { connecting?: string };
    output: {
      brandId: null | string;
      orgId: null | string;
      params: { [key: string]: string };
      route:
        "brand-closed" | "connect" | "onboarding/setup" | "phone" | "plan-needed" | "tabs/today";
      step: 1 | 2 | 3 | null;
    };
  };
  "setup.editSetupItem": {
    input: {
      content?: string;
      examples?: { question: string; reply: string }[];
      id: string;
      price?: null | string;
      title?: string;
    };
    output: {};
  };
  "setup.finishFreeSetup": { input: { [key: string]: never }; output: null };
  "setup.finishFromAnswers": { input: { [key: string]: never }; output: null };
  "setup.finishSetup": { input: { mode: "approve" | "auto"; topics: string[] }; output: null };
  "setup.firstPostIdeasAction": {
    input: { avoid: string[]; more: boolean };
    output: { drafts: { text: string; title: string }[]; ok: true };
  };
  "setup.firstPostStatus": {
    input: { postId?: string };
    output: {
      post: null | {
        error: null | string;
        id: string;
        media: null | { type: "image" | "video"; url: string };
        platform: string;
        status: string;
        text: string;
        url: null | string;
      };
    };
  };
  "setup.goToSetupScreen": {
    input: {
      screen:
        "chat" | "how" | "missed" | "money" | "name" | "quick" | "replies" | "waiting" | "wanted";
    };
    output: null;
  };
  "setup.leaveOnboarding": { input: { how: "finish_later" | "go_home" }; output: null };
  "setup.loadArrived": { input: { platform: string }; output: { connected: boolean } };
  "setup.loadConnectScreen": {
    input: { error?: string; platform?: string };
    output: {
      full: boolean;
      hasBrand: boolean;
      later: { label: string; line: string; notInApp: null | string; platform: string }[];
      mayConnect: boolean;
      more: { label: string; line: string; notInApp: null | string; platform: string }[];
      nameFirst: boolean;
      organizationName: string;
      places: { label: string; line: string; notInApp: null | string; platform: string }[];
      problem:
        | null
        | { body: string; kind: "didnt-connect"; platform: string; reason: null | string }
        | { kind: "cancelled"; platform: string }
        | { kind: "facebook-no-page"; why: "declined" | "not-admin" | "unknown" }
        | { kind: "free-full" }
        | { kind: "instagram-personal" }
        | { kind: "message"; platform: null | string; text: string };
      soon: { label: string; line: string; notInApp: null | string; platform: string }[];
      suggested: string;
      unfinished: null | {
        ask: boolean;
        hideInMs: number;
        id: string;
        platform: string;
        showInMs: number;
      };
    };
  };
  "setup.loadConnecting": { input: { reconcile?: boolean }; output: { connected: boolean } };
  "setup.loadDmsAnswer": {
    input: { from?: "dms" | "engagement" };
    output: {
      facts: {
        entryId: null | string;
        field: "address" | "contact" | "hours" | "price";
        value: null | string;
      }[];
      firstPostLive: boolean;
      from: "dms" | "engagement";
      limitNote: null | string;
      next: null | { label: string; platform: string };
      onFree: boolean;
      others: { label: string; notInApp: null | string; platform: string }[];
      platform: string;
      queue: {
        author: string;
        closesAt: null | string;
        draft: null | { body: string; draftId: string };
        itemId: string;
        kind: "comment" | "dm";
        needsYou: boolean;
        notDrafted: boolean;
        platform: string;
        receivedAt: string;
        text: string;
        writing: boolean;
      }[];
      undoMs: number;
    };
  };
  "setup.loadFirstPost": {
    input: { day?: boolean; fresh?: boolean; savedId?: string };
    output: {
      day: null | { idea: string; photo: null | string; text: string };
      saved: null | { id: string; text: string; title: string; used: boolean };
      screen: {
        brandName: string;
        businessId: string;
        combined: boolean;
        connected: string[];
        destinations: { id: string; label: string; platform: string; username: null | string }[];
        hasPlace: boolean;
        kindKnown: boolean;
        namePending: boolean;
        noCard: boolean;
        posted: null | {
          error: null | string;
          id: string;
          media: null | { type: "image" | "video"; url: string };
          platform: string;
          status: string;
          text: string;
          url: null | string;
        };
        tag: "brand" | "engagement" | "replies";
        waiting: null | { count: number; days: number; quote: null | string; replyReady: boolean };
      };
    };
  };
  "setup.loadMissedAnswer": {
    input: { platform?: string };
    output: {
      business: { from: null | string; kind: null | string; name: null | string };
      facts: {
        entryId: null | string;
        field: "address" | "contact" | "hours" | "price";
        from: null | string;
        label: string;
        value: null | string;
      }[];
      more: { label: string; notInApp: null | string; platform: string }[];
      now: string;
      onFree: boolean;
      platform: string;
      platformName: string;
      queue: {
        author: string;
        closesAt: null | string;
        draft: null | { body: string; draftId: string };
        itemId: string;
        kind: "comment" | "dm";
        needsYou: boolean;
        notDrafted: boolean;
        platform: string;
        receivedAt: string;
        text: string;
        writing: boolean;
      }[];
      sentBefore: number;
      undoMs: number;
    };
  };
  "setup.loadMissedReturn": {
    input: { lastVisit?: number };
    output: {
      facts: {
        answered: { author: string; sentAt: string; text: string }[];
        answeredCount: number;
        closeSoon: { author: string; hours: number }[];
        closeToday: number;
        commentsOpen: number;
        groups: {
          closeSoon: { author: string; hours: number }[];
          comments: number;
          dms: number;
          platform: string;
        }[];
        lockedSince: number;
        lostNames: string[];
        newDrafted: number;
        newSince: number;
      };
      firstName: string;
      look: "away" | "caught_up" | "same_day";
      more: { label: string; notInApp: null | string; platform: string }[];
      now: string;
      onFree: boolean;
      platform: string;
      posts: null | {
        first: null | {
          error: null | string;
          id: string;
          media: null | { type: "image" | "video"; url: string };
          platform: string;
          status: string;
          text: string;
          url: null | string;
        };
        needsMedia: null | { button: string; long: string; short: string };
        noCard: boolean;
        platformName: string;
        posts: {
          clock: string;
          date: number;
          id: string;
          mayPost: boolean;
          month: string;
          status: null | string;
          taken: boolean;
          text: string;
          title: string;
          weekday: string;
        }[];
      };
      since: string;
    };
  };
  "setup.loadNewPlatform": {
    input: { failed?: boolean; platform: string };
    output:
      | { found: null | { comments: number; messages: number }; look: "reading" }
      | {
          groups: {
            closeSoon: { author: string; hours: number }[];
            comments: number;
            dms: number;
            platform: string;
          }[];
          look: "missed";
          mayAnswer: boolean;
          waiting: number;
        }
      | { look: "connecting" }
      | { look: "failed" };
  };
  "setup.loadNextAccount": {
    input: { connect?: string };
    output: {
      businessName: string;
      canConnect: boolean;
      connected: null | { label: string; platform: string };
      places: { label: string; needs: string; notInApp: null | string; platform: string }[];
      room: null | number;
      suggested: null | string;
    };
  };
  "setup.loadNextPosts": {
    input: { [key: string]: never };
    output: {
      brandName: string;
      connected: boolean;
      hours: { long: string; short: string };
      needsMedia: null | { button: string; long: string; short: string };
      noCard: boolean;
      paid: boolean;
      posts: {
        clock: string;
        date: number;
        id: string;
        month: string;
        status: null | string;
        taken: boolean;
        text: string;
        title: string;
        weekday: string;
      }[];
      schedule: string;
      scheduleOn: string;
    };
  };
  "setup.loadPagePhotos": {
    input: { [key: string]: never };
    output: { photos: { createdTime: null | string; id: string; picture: string }[] };
  };
  "setup.loadReadingProgress": {
    input: { [key: string]: never };
    output: null | {
      capped: boolean;
      catchUpId: string;
      commentsFound: number;
      commentsOnly?: boolean;
      dmAccessMissing: boolean;
      handle: null | string;
      hold: "asking" | "go" | "pending";
      knowStamp: null | string;
      messagesFound: number;
      messagesRereading?: boolean;
      phase: "drafting" | "reading" | "ready" | "sorting";
      platform: string;
      postComments?: null | number;
      postLikes?: null | number;
      postTimes?: string[];
      postsFound?: null | number;
      readFailed?: boolean;
      readyAt?: null | string;
      startedAt?: string;
      topQuestionsDone?: boolean;
      topQuestionsReady?: boolean;
      waiting: number;
    };
  };
  "setup.loadScheduled": {
    input: { [key: string]: never };
    output:
      | { scheduled: null }
      | {
          scheduled: {
            failed: number;
            hasInstagram: boolean;
            needsMedia: null | { button: string; long: string; short: string };
            posts: { id: string; title: string; when: string; whenShort: string }[];
            scheduledOn: string;
          };
        };
  };
  "setup.loadSetupScreen": {
    input: { connecting?: string; screen?: string };
    output:
      | {
          businessName: null | string;
          cardFirst: boolean;
          connected: boolean;
          done: [boolean, boolean, boolean];
          found: null | number;
          fromApp: boolean;
          inApp: boolean;
          kind: "ai";
          onFree: boolean;
          platform: string;
          reading: boolean;
          screen: "ai" | "ai-paste" | "ai-review" | "teach";
          tenantId: string;
        }
      | {
          cardFirst: boolean;
          chat: {
            answers: number;
            autoAllowed: boolean;
            brandName: string;
            buyers: number;
            canSend: boolean;
            cardFirst?: boolean;
            custom: string[];
            facts: {
              entryId: null | string;
              field: "address" | "answer" | "area" | "contact" | "hours" | "price";
              from: null | string;
              label: string;
              value: null | string;
            }[];
            finished: boolean;
            firstName: string;
            kind: null | string;
            kindWords: string;
            known: {
              field: "address" | "answer" | "area" | "contact" | "hours" | "price";
              id: string;
              label: string;
              value: string;
            }[];
            log: {
              entries: (
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    done: boolean;
                    id: number;
                    what: "facts" | "kind" | "mode" | "replies" | "topics";
                    who: "ask";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    field: "address" | "area" | "contact" | "hours" | "price";
                    id: number;
                    who: "missing";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    id: number;
                    options: {
                      field: "address" | "answer" | "area" | "contact" | "hours" | "price";
                      id: string;
                      label: string;
                      value: string;
                    }[];
                    text: string;
                    who: "which";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    id: number;
                    sent: boolean;
                    text: string;
                    who: "feedback";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    id: number;
                    text: string;
                    who: "me";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    id: number;
                    text: string;
                    who: "waggle";
                  }
                | {
                    at:
                      | "done"
                      | "facts"
                      | "kind"
                      | "missing"
                      | "mode"
                      | "name"
                      | "needyou"
                      | "replies"
                      | "topics";
                    id: number;
                    turn:
                      | {
                          before: null | string;
                          entryId: null | string;
                          field: "address" | "answer" | "area" | "contact" | "hours" | "price";
                          kind: "propose";
                          value: string;
                        }
                      | {
                          days: {
                            close: string;
                            day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
                            open: string;
                          }[];
                          entryId: null | string;
                          kind: "hours";
                          unread: boolean;
                        }
                      | {
                          entryId: null | string;
                          kind: "answer";
                          value: null | string;
                          which: boolean;
                        }
                      | {
                          entryId: null | string;
                          kind: "address" | "contact";
                          unread: boolean;
                          value: string;
                        }
                      | { entryId: string; kind: "sync"; label: string; value: string }
                      | {
                          feature:
                            "bookings" | "calendar" | "other" | "payments" | "pictures" | "posting";
                          kind: "unsupported";
                        }
                      | {
                          field:
                            "address" | "answer" | "area" | "contact" | "hours" | "price" | null;
                          kind: "ask_which";
                        }
                      | { kind: "error" }
                      | { kind: "limited" }
                      | { kind: "off_topic" }
                      | { kind: "secret" };
                    typed: string;
                    who: "turn";
                  }
              )[];
              need: {
                [key: string]: {
                  author: string;
                  kind: "later" | "queued" | "reply" | "sent" | "still";
                };
              };
            };
            namePending: boolean;
            nameTag: null | string;
            onboardingOpen?: boolean;
            outOfReplies: boolean;
            platformWord: string;
            readBefore: null | string;
            replies: {
              approved: boolean;
              author: null | string;
              category: null | string;
              draftId: string;
              hoursLeft: null | number;
              itemId: string;
              kind: string;
              receivedAt: string;
              reply: string;
              status: string;
              text: string;
              topic:
                | "complaint"
                | "delivery"
                | "hours"
                | "location"
                | "order"
                | "price"
                | "question"
                | "spam";
            }[];
            saved: {
              facts?: "ok";
              kind?: string;
              kindWords?: string;
              labels?: {
                facts?: string;
                kind?: string;
                mode?: string;
                name?: string;
                replies?: string;
                topics?: string;
              };
              missing?: {
                address?: "saved" | "skipped";
                area?: "saved" | "skipped";
                contact?: "saved" | "skipped";
                hours?: "saved" | "skipped";
                price?: "saved" | "skipped";
              };
              mode?: "approve" | "auto";
              needyou?: "done";
              replies?: "none" | "sent" | "skipped";
              sent?: number;
              skippedAnswers?: true;
              toAsk?: ("address" | "area" | "contact" | "hours" | "price")[];
              topics?: string[];
            };
            suggested: string[];
            tenantId: string;
            topics: { id: string; label: string; locked: boolean; on: boolean }[];
            unchecked: { [key: string]: string[] };
            urgent: string[];
            waiting: {
              author: string;
              category: null | string;
              itemId: string;
              kind: string;
              ownReply: boolean;
              text: string;
            }[];
            wanted: { count: number; label: string; muted?: boolean }[];
            writing: { done: number; of: number };
          };
          done: [boolean, boolean, boolean];
          inApp: boolean;
          kind: "chat";
          note: null | string;
          onFree: boolean;
        }
      | {
          cardFirst: boolean;
          done: [boolean, boolean, boolean];
          handle: string;
          inApp: boolean;
          kind: "starting";
          mayReply: boolean;
          onFree: boolean;
          platform: string;
          platformId: string;
        }
      | {
          cardFirst: boolean;
          done: [boolean, boolean, boolean];
          inApp: boolean;
          kind: "connecting";
          onFree: boolean;
        }
      | {
          cardFirst: boolean;
          done: [boolean, boolean, boolean];
          inApp: boolean;
          kind: "first-reply";
          note: null | string;
          onFree: boolean;
          reply: {
            ago: string;
            message: string;
            more: null | string;
            name: string;
            pair: string;
            reply: string;
          };
        }
      | {
          cardFirst: boolean;
          done: [boolean, boolean, boolean];
          inApp: boolean;
          kind: "results";
          mayReply: boolean;
          onFree: boolean;
          story: {
            atResults: boolean;
            brandName: null | string;
            bubbles?: string[] | null;
            choice: null | { startPath: "dms" | "engagement" | null };
            closeToday: number;
            commentsOpen: number;
            dayPost?: null | { photo: null | string; text: string; things: number };
            days: { comments: number; dms: number; noReply: number }[];
            dmAccessMissing: boolean;
            dmsOpen: number;
            firstName: string;
            firstReply?: boolean;
            freeAsk?: null | { waiting: number };
            handle: string;
            hold?: "asking" | "go" | "pending";
            into3:
              | "chat"
              | "how"
              | "missed"
              | "money"
              | "name"
              | "quick"
              | "replies"
              | "waiting"
              | "wanted";
            know?: null | {
              ask: null | {
                cards: {
                  address: null | string;
                  adds: string;
                  hours: string[];
                  kind: string;
                  name: string;
                  phone: null | string;
                  placeId: string;
                }[];
              };
              askWebsite: boolean;
              noListingLine: boolean;
              pageWord: string;
              readingWebsite: null | string;
              rows: {
                label: string;
                source:
                  | "facebook_page"
                  | "google_listing"
                  | "instagram_profile"
                  | "link_in_bio"
                  | "post_caption"
                  | "website";
                toCheck: number;
                what: string;
                where: null | string;
              }[];
              searchAgain: null | { city: string; name: string };
              skippedSocial: null | string;
            };
            locked: number;
            lockedSpam: number;
            more: { label: string; notInApp: null | string; platform: string; upgrade: boolean }[];
            needYou: number;
            now: string;
            onItsOwn?: null | {
              accountId: string;
              screen: {
                price: null | { why: string };
                suggestions: {
                  kind:
                    | "book"
                    | "giveaway"
                    | "info"
                    | "menu"
                    | "quote"
                    | "shop"
                    | "story_thanks"
                    | "view";
                  message: string;
                  on: boolean;
                  title: string;
                  where: string;
                  why: null | string;
                }[];
              };
            };
            pastDms: boolean;
            platform: string;
            progress: null | {
              capped: boolean;
              catchUpId: string;
              commentsFound: number;
              commentsOnly?: boolean;
              dmAccessMissing: boolean;
              handle: null | string;
              messagesFound: number;
              messagesRereading?: boolean;
              phase: "drafting" | "reading" | "ready" | "sorting";
              platform: string;
              postComments?: null | number;
              postLikes?: null | number;
              postTimes?: string[];
              postsFound?: null | number;
              readFailed?: boolean;
              readyAt?: null | string;
              startedAt?: string;
              topQuestionsDone?: boolean;
              topQuestionsReady?: boolean;
              waiting: number;
            };
            quiet?: null | {
              brandName: null | string;
              busy?: boolean;
              connected: string[];
              guessed: boolean;
              handle: null | string;
              messageDays: number[];
              messages: number;
              path: "new" | "quiet";
              platform: string;
              platformId: string;
              postDays: number[];
              postsFound: null | number;
              tag: "brand" | "engagement" | "replies";
              waitingNow: null | {
                count: number;
                days: number;
                quote: null | string;
                replyReady: boolean;
              };
            };
            readAgain?: null | {
              kind: "allowed" | "auto" | "wait";
              line: string;
              until: null | string;
            };
            readBefore: null | string;
            replies: number;
            reviewsOpen: number;
          };
        };
  };
  "setup.loadStrip": {
    input: { [key: string]: never };
    output: { comments: number; dms: number; noReply: number }[] | null;
  };
  "setup.loadWaitingPosts": {
    input: { [key: string]: never };
    output: {
      brandName: null | string;
      connected: string[];
      platformId: string;
      platformName: string;
      posts: {
        first: null | {
          error: null | string;
          id: string;
          media: null | { type: "image" | "video"; url: string };
          platform: string;
          status: string;
          text: string;
          url: null | string;
        };
        needsMedia: null | { button: string; long: string; short: string };
        noCard: boolean;
        platformName: string;
        posts: {
          clock: string;
          date: number;
          id: string;
          mayPost: boolean;
          month: string;
          status: null | string;
          taken: boolean;
          text: string;
          title: string;
          weekday: string;
        }[];
      };
      waiting: null | { count: number; days: number; quote: null | string; replyReady: boolean };
    };
  };
  "setup.pasteSetup": { input: { text: string }; output: { saved?: number } };
  "setup.pickStartPathAction": {
    input: {
      from: "choice" | "nothing" | "read_before";
      path: "dms" | "engagement";
      suggested: "dms" | "engagement" | null;
    };
    output: { ok: boolean };
  };
  "setup.postFirstPost": {
    input: {
      consent?: boolean;
      media: null | {
        height?: null | number;
        seconds?: null | number;
        type: "image" | "video";
        url: string;
        width?: null | number;
      };
      text: string;
    };
    output: {
      ok: true;
      post: {
        error: null | string;
        id: string;
        media: null | { type: "image" | "video"; url: string };
        platform: string;
        status: string;
        text: string;
        url: null | string;
      };
    };
  };
  "setup.postSavedPost": {
    input: {
      consent?: boolean;
      id: string;
      media: null | {
        height?: null | number;
        seconds?: null | number;
        type: "image" | "video";
        url: string;
        width?: null | number;
      };
      text: string;
    };
    output: {
      ok: true;
      post: {
        error: null | string;
        id: string;
        media: null | { type: "image" | "video"; url: string };
        platform: string;
        status: string;
        text: string;
        url: null | string;
      };
    };
  };
  "setup.readAgainAction": { input: { [key: string]: never }; output: {} };
  "setup.recordAnswerStep": {
    input: {
      details?: { [key: string]: boolean | null | number | string };
      step: "answer_started" | "answers_done" | "chip_tapped" | "missed_viewed";
    };
    output: null;
  };
  "setup.removeSetupItem": { input: { id: string }; output: {} };
  "setup.saveChatAnswer": {
    input:
      | {
          checked: string[];
          label?: string;
          step: "facts";
          toAsk: ("address" | "area" | "contact" | "hours" | "price")[];
        }
      | {
          field: "address" | "area" | "contact" | "hours" | "price";
          outcome: "saved" | "skipped";
          step: "missing";
        }
      | { kind: string; label?: string; step: "kind"; words?: string }
      | { label?: string; mode: "approve" | "auto"; step: "mode" }
      | { label?: string; name: string; step: "name" }
      | { label?: string; replies: "none" | "sent" | "skipped"; sent: number; step: "replies" }
      | { label?: string; step: "topics"; topics: string[] }
      | { step: "needyou" };
    output: { id?: string; line?: string; value?: string };
  };
  "setup.saveChatFact": {
    input: {
      entryId: null | string;
      field: "address" | "answer" | "area" | "contact" | "hours" | "price";
      value: string;
    };
    output: { id?: string; line?: string; value?: string };
  };
  "setup.saveChatHours": {
    input: {
      days: {
        close: string;
        day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
        open: string;
      }[];
      entryId: null | string;
    };
    output: { id?: string; line?: string; value?: string };
  };
  "setup.saveChatLog": {
    input: {
      entries: (
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            done: boolean;
            id: number;
            what: "facts" | "kind" | "mode" | "replies" | "topics";
            who: "ask";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            field: "address" | "area" | "contact" | "hours" | "price";
            id: number;
            who: "missing";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            id: number;
            options: {
              field: "address" | "answer" | "area" | "contact" | "hours" | "price";
              id: string;
              label: string;
              value: string;
            }[];
            text: string;
            who: "which";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            id: number;
            sent: boolean;
            text: string;
            who: "feedback";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            id: number;
            text: string;
            who: "me";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            id: number;
            text: string;
            who: "waggle";
          }
        | {
            at:
              | "done"
              | "facts"
              | "kind"
              | "missing"
              | "mode"
              | "name"
              | "needyou"
              | "replies"
              | "topics";
            id: number;
            turn:
              | {
                  before: null | string;
                  entryId: null | string;
                  field: "address" | "answer" | "area" | "contact" | "hours" | "price";
                  kind: "propose";
                  value: string;
                }
              | {
                  days: {
                    close: string;
                    day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
                    open: string;
                  }[];
                  entryId: null | string;
                  kind: "hours";
                  unread: boolean;
                }
              | { entryId: null | string; kind: "answer"; value: null | string; which: boolean }
              | {
                  entryId: null | string;
                  kind: "address" | "contact";
                  unread: boolean;
                  value: string;
                }
              | { entryId: string; kind: "sync"; label: string; value: string }
              | {
                  feature: "bookings" | "calendar" | "other" | "payments" | "pictures" | "posting";
                  kind: "unsupported";
                }
              | {
                  field: "address" | "answer" | "area" | "contact" | "hours" | "price" | null;
                  kind: "ask_which";
                }
              | { kind: "error" }
              | { kind: "limited" }
              | { kind: "off_topic" }
              | { kind: "secret" };
            typed: string;
            who: "turn";
          }
      )[];
      need: {
        [key: string]: { author: string; kind: "later" | "queued" | "reply" | "sent" | "still" };
      };
    };
    output: {};
  };
  "setup.saveFirstPostFact": {
    input:
      | { ask: "kind"; kind: string; words?: string }
      | { ask: "name"; name: string }
      | { ask: "place"; value: string };
    output: {};
  };
  "setup.saveKnownFact": {
    input: {
      days?: {
        close: string;
        day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
        open: string;
      }[];
      entryId: null | string;
      field: "address" | "contact" | "hours" | "price";
      value?: string;
    };
    output: { id?: string; line?: string; value?: string };
  };
  "setup.saveReadAnswerAction": {
    input: { question: "often" | "reach" | "want"; value: null | string };
    output:
      | {
          answers: {
            often?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
            reach?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
            want?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
          };
          ok: true;
        }
      | { ok: false };
  };
  "setup.saveSetupScreen": {
    input: {
      screen:
        "chat" | "how" | "missed" | "money" | "name" | "quick" | "replies" | "waiting" | "wanted";
    };
    output: null;
  };
  "setup.saveVoice": {
    input: { examples: { question: string; reply: string }[]; tone: string };
    output: {};
  };
  "setup.savedPostStatus": {
    input: { id: string };
    output: {
      post: null | {
        error: null | string;
        id: string;
        media: null | { type: "image" | "video"; url: string };
        platform: string;
        status: string;
        text: string;
        url: null | string;
      };
    };
  };
  "setup.scheduleNextPostsNow": { input: { [key: string]: never }; output: {} };
  "setup.sendAnswer": {
    input: { body?: string; draftId: string; itemId: string };
    output: { ok: true };
  };
  "setup.sendFinishLinkFromConnect": {
    input: { platform: "facebook" | "instagram" | "tiktok" };
    output: { email: string; ok: true };
  };
  "setup.sendSetupReplies": {
    input: {
      next?:
        | "chat"
        | "how"
        | "missed"
        | "money"
        | "name"
        | "quick"
        | "replies"
        | "waiting"
        | "wanted"
        | null;
      pairs: string[];
    };
    output: { sent?: number; skipped?: number };
  };
  "setup.setUpWithAiAnyway": { input: { [key: string]: never }; output: null };
  "setup.settleReadAnswersAction": {
    input: { [key: string]: never };
    output:
      | {
          answers: {
            often?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
            reach?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
            want?: { at: string; state: "answered" | "guessed" | "skipped"; value: null | string };
          };
          ok: true;
        }
      | { ok: false };
  };
  "setup.skipFirstPostFact": { input: { ask: "kind" | "name" | "place" }; output: null };
  "setup.skipIntoChat": { input: { [key: string]: never }; output: null };
  "setup.skipSetupAnswers": { input: { [key: string]: never }; output: null };
  "setup.skipWaitingMessages": { input: { itemIds: string[] }; output: null };
  "setup.teachAnswer": {
    input: { facts: string; itemId: string };
    output: { needsYou: true } | { reply: { body: string; draftId: string } } | { writing: true };
  };
  "setup.teachFactAnswer": {
    input: {
      days?: {
        close: string;
        day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
        open: string;
      }[];
      entryId: null | string;
      field: "address" | "contact" | "hours" | "price";
      itemId: string;
      value?: string;
    };
    output:
      | { needsYou: true; saved?: { id: string; value: string } }
      | { reply: { body: string; draftId: string }; saved?: { id: string; value: string } }
      | { saved?: { id: string; value: string }; writing: true };
  };
  "setup.typeToWaggle": {
    input: {
      target: null | {
        field: "address" | "answer" | "area" | "contact" | "hours" | "price";
        id: null | string;
      };
      text: string;
    };
    output:
      | {
          before: null | string;
          entryId: null | string;
          field: "address" | "answer" | "area" | "contact" | "hours" | "price";
          kind: "propose";
          value: string;
        }
      | {
          days: {
            close: string;
            day: "fri" | "mon" | "sat" | "sun" | "thu" | "tue" | "wed";
            open: string;
          }[];
          entryId: null | string;
          kind: "hours";
          unread: boolean;
        }
      | { entryId: null | string; kind: "answer"; value: null | string; which: boolean }
      | { entryId: null | string; kind: "address" | "contact"; unread: boolean; value: string }
      | { entryId: string; kind: "sync"; label: string; value: string }
      | {
          feature: "bookings" | "calendar" | "other" | "payments" | "pictures" | "posting";
          kind: "unsupported";
        }
      | {
          field: "address" | "answer" | "area" | "contact" | "hours" | "price" | null;
          kind: "ask_which";
        }
      | { kind: "error" }
      | { kind: "limited" }
      | { kind: "off_topic" }
      | { kind: "secret" };
  };
  "setup.undoAnswer": { input: { draftId: string; itemId: string }; output: { ok: true } };
  "setup.writeAgainAnswer": {
    input: { itemId: string };
    output: { needsYou: true } | { reply: { body: string; draftId: string } } | { writing: true };
  };
  "setup.writeAnswer": {
    input: { itemId: string };
    output: { needsYou: true } | { reply: { body: string; draftId: string } } | { writing: true };
  };
  "setup.writeFirstPostAction": {
    input: {
      current: string;
      hasPhoto: boolean;
      idea: string;
      mode: "again" | "shorter" | "write";
    };
    output: { ok: true; text: string };
  };
  "setup.writeNextPostsAction": {
    input: { [key: string]: never };
    output: {
      hours: { long: string; short: string };
      ok: true;
      posts: {
        clock: string;
        date: number;
        id: string;
        month: string;
        status: null | string;
        taken: boolean;
        text: string;
        title: string;
        weekday: string;
      }[];
      schedule: string;
    };
  };
  "tenants.addBrand": {
    input: { name: string };
    output: { brandId: string; organizationId: string };
  };
  "tenants.requestPasswordReset": {
    input: { email: string };
    output: { email?: string; sent?: string };
  };
  "tenants.signUp": {
    input: { email: string; fullName: string; password: string };
    output: { existing?: boolean; message?: string };
  };
  "today.loadFreeToday": {
    input: { [key: string]: never };
    output:
      | {
          connected: string;
          free: true;
          kind: "answer";
          line: string;
          next: null | string;
          platformName: string;
          queue: {
            author: string;
            closesAt: null | string;
            draft: null | { body: string; draftId: string };
            itemId: string;
            kind: "comment" | "dm";
            needsYou: boolean;
            notDrafted: boolean;
            platform: string;
            receivedAt: string;
            text: string;
            writing: boolean;
          }[];
          ready: {
            author: string;
            closesAt: null | string;
            draft: null | { body: string; draftId: string };
            itemId: string;
            kind: "comment" | "dm";
            needsYou: boolean;
            notDrafted: boolean;
            platform: string;
            receivedAt: string;
            text: string;
            writing: boolean;
          }[];
          title: string;
          using: number;
          welcome: string;
        }
      | { free: false }
      | {
          free: true;
          home: {
            brandName: null | string;
            connected: string[];
            first: null | {
              error: null | string;
              id: string;
              media: null | { type: "image" | "video"; url: string };
              platform: string;
              status: string;
              text: string;
              url: null | string;
            };
            platformId: string;
            platformName: string;
            posts: {
              first: null | {
                error: null | string;
                id: string;
                media: null | { type: "image" | "video"; url: string };
                platform: string;
                status: string;
                text: string;
                url: null | string;
              };
              needsMedia: null | { button: string; long: string; short: string };
              noCard: boolean;
              platformName: string;
              posts: {
                clock: string;
                date: number;
                id: string;
                mayPost: boolean;
                month: string;
                status: null | string;
                taken: boolean;
                text: string;
                title: string;
                weekday: string;
              }[];
            };
            postsFound: null | number;
            waiting: null | {
              count: number;
              days: number;
              quote: null | string;
              replyReady: boolean;
            };
          };
          kind: "engagement";
        };
  };
  "today.loadToday": {
    input: { [key: string]: never };
    output:
      | {
          accounts: { id: string; name: string; platform: string; working: boolean }[];
          activity: {
            at: string;
            authorName: null | string;
            itemId: string;
            kind: "call" | "comment" | "dm" | "review";
            text: string;
            what: "answered" | "ignored";
          }[];
          canSend: boolean;
          catchUp:
            | null
            | {
                copy: { line: string; link: string; title: string };
                href: string;
                id: string;
                kind: "progress";
                phase: "drafting" | "reading" | "ready" | "sorting";
                platform: string;
              }
            | {
                copy: {
                  lines: string[];
                  missedLink: null | string;
                  missedTitle: null | string;
                  title: string;
                };
                finished: boolean;
                id: string;
                kind: "summary";
                platform: string;
              };
          free: false;
          greeting: string;
          idle: null | { body: string; canConnect: boolean; platforms: string[]; title: string };
          line: null | string;
          name: null | string;
          nextPost: null | { id: string; platforms: number; scheduledFor: string; title: string };
          onlyYou: {
            count: number;
            line: string;
            rows: {
              ago: string;
              chip: string;
              itemId: string;
              name: string;
              platform: string;
              text: string;
            }[];
          };
          phoneRows: {
            count: number;
            href: string;
            line?: string;
            strong?: boolean;
            title: string;
          }[];
          planNote: null | { body: string; title: string };
          postsThisWeek: number;
          priceTip: null | string;
          ready: {
            items: {
              ago: string;
              draftId: string;
              itemId: string;
              media: string;
              name: string;
              platform: string;
              reply: string;
              source: null | string;
              text: string;
              where: string;
            }[];
            more: number;
            sendLabel: string;
          };
          replyMax: number;
          seeEverything: boolean;
          state: "caught-up" | "no-accounts" | "quiet" | "waiting";
          teachLine: string;
          undoMs: number;
          walter: boolean;
          watching: string[];
          week: {
            accounts: {
              count: number;
              id: string;
              label: string;
              platform: string;
              share: number;
            }[];
            couldntRead: null | string;
            gaps: { text: string; times: number }[];
            gapsTitle: null | string;
            initial:
              | { kind: "checking"; label: string; note: null | string; runId: string }
              | { kind: "idle" }
              | { kind: "used"; line: string };
            quiet: null | string;
            subtitle:
              | { checked: null; firstRun: string; range: null; shortRange: null }
              | { checked: string; firstRun: null; range: string; shortRange: string };
            tiles: (
              | { label: string; n: number; short: string; sub: string }
              | { label: string; n: number; sub: null | string }
            )[];
            topics: { count: number; label: string; topic: string }[];
          };
        }
      | { free: true };
  };
  "weekly.checkNowAction": {
    input: { [key: string]: never };
    output:
      | { couldntRead: null | string; kind: "checked"; line: string }
      | { kind: "checking"; label: string; note: null | string; runId: string }
      | { kind: "error"; line: string }
      | { kind: "idle" }
      | { kind: "used"; line: string };
  };
  "weekly.weeklyProgressAction": {
    input: { runId: string };
    output:
      | { couldntRead: null | string; kind: "checked"; line: string }
      | { kind: "checking"; label: string; note: null | string; runId: string }
      | { kind: "error"; line: string }
      | { kind: "idle" }
      | { kind: "used"; line: string };
  };
};

export type MobileError =
  | {
      code: "action_error";
      field?: string;
      message: string;
      own?: true;
      sent?: number;
      unticked?: string[];
    }
  | {
      code:
        | "bad_input"
        | "brand_unavailable"
        | "client_not_allowed"
        | "not_found"
        | "server_error"
        | "unauthenticated"
        | "unknown_action";
      message: string;
    };

export type MobileReply<T = unknown> =
  | { data: T; next?: undefined; ok: true }
  | { data: null; next: MobileRoute; ok: true }
  | { error: MobileError; ok: false };

export type MobileRoute =
  | { params: { path: string }; route: "unknown" }
  | {
      params: { [key: string]: string };
      route:
        | "brand-closed"
        | "connect"
        | "onboarding/answer"
        | "onboarding/connected"
        | "onboarding/day"
        | "onboarding/first-post"
        | "onboarding/next-account"
        | "onboarding/next-posts"
        | "onboarding/scheduled"
        | "onboarding/setup"
        | "onboarding/waiting"
        | "phone"
        | "plan-needed"
        | "tabs/contacts"
        | "tabs/inbox"
        | "tabs/more"
        | "tabs/teach"
        | "tabs/today";
    };
