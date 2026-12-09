import type { AccountPost, ProviderComment, ProviderConversation, ProviderMessage } from "./types";

// Local only (MOCK_SAMPLE_INBOX=1 with SOCIAL_PROVIDER_MODE=mock): what a made-up café's account
// "already had" when it connects, so onboarding (connect → scan → the owner's pick) can be tested
// without a real Facebook Page or Instagram account. Every name and message here is invented.

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export interface MockSampleInbox {
  conversations: (ProviderConversation & { messages: ProviderMessage[] })[];
  posts: { postId: string; caption: string | null; comments: ProviderComment[] }[];
  accountPosts: AccountPost[];
}

/** 6 DMs waiting (so the scan suggests the DMs path), 1 answered, 2 posts with comments. */
export function mockSampleInbox(now: Date = new Date()): MockSampleInbox {
  const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const waiting: [string, string, number][] = [
    ["Maya R.", "Hi! Are you open on Sunday mornings?", 3 * HOUR],
    ["Jon P.", "Do you have oat milk?", 9 * HOUR],
    ["Lia Santos", "Can I book the back room for 12 people on Saturday?", 1 * DAY],
    ["Ben K.", "Do you sell gift cards?", 2 * DAY],
    ["Ana M.", "Is there parking nearby?", 4 * DAY],
    ["Tomás", "Do you do catering for office meetings?", 6 * DAY],
  ];
  const conversations: MockSampleInbox["conversations"] = waiting.map(([name, text, ago], i) => ({
    id: `mock_conv_${i + 1}`,
    participantId: `mock_person_${i + 1}`,
    participantName: name,
    updatedTime: at(ago),
    messages: [
      {
        id: `mock_msg_${i + 1}`,
        direction: "incoming",
        text,
        createdAt: at(ago),
        senderName: name,
      },
    ],
  }));
  conversations.push({
    id: "mock_conv_7",
    participantId: "mock_person_7",
    participantName: "Chris D.",
    updatedTime: at(10 * DAY - HOUR),
    messages: [
      {
        id: "mock_msg_7b",
        direction: "outgoing",
        text: "Yes, we're dog friendly on the patio!",
        createdAt: at(10 * DAY - HOUR),
      },
      {
        id: "mock_msg_7a",
        direction: "incoming",
        text: "Can I bring my dog?",
        createdAt: at(10 * DAY),
        senderName: "Chris D.",
      },
    ],
  });

  const comment = (id: string, author: string, text: string, ago: number): ProviderComment => ({
    id,
    text,
    authorName: author,
    fromOwner: false,
    createdAt: at(ago),
  });
  const posts: MockSampleInbox["posts"] = [
    {
      postId: "mock_post_1",
      caption: "New seasonal latte is here 🍂",
      comments: [
        comment("mock_cmt_1", "Sara L.", "How much is it?", 5 * HOUR),
        comment("mock_cmt_2", "Mike T.", "Is it available iced?", 1 * DAY),
        { ...comment("mock_cmt_3", "Priya", "Looks amazing!", 2 * DAY), ownerReplied: true },
      ],
    },
    {
      postId: "mock_post_2",
      caption: "Fresh sourdough every morning from 7",
      comments: [comment("mock_cmt_4", "Dan W.", "What time do you close?", 3 * DAY)],
    },
  ];

  const accountPosts: AccountPost[] = [
    ["mock_post_1", "New seasonal latte is here 🍂", 2 * DAY, 3],
    ["mock_post_2", "Fresh sourdough every morning from 7", 5 * DAY, 1],
    ["mock_post_3", "Live music this Friday night", 12 * DAY, 0],
  ].map(([id, message, ago, comments]) => ({
    id: id as string,
    message: message as string,
    createdTime: at(ago as number),
    permalink: null,
    picture: null,
    mediaType: "image",
    commentCount: comments as number,
    likeCount: 12,
  }));

  return { conversations, posts, accountPosts };
}
