/** A block is a paragraph, or a list of bullet points. */
export type LegalBlock = string | string[];
export interface LegalSection {
  heading: string;
  body: LegalBlock[];
}
export interface LegalDoc {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}
export interface LegalTexts {
  /** Shown above every document until a lawyer has reviewed it. */
  draftNotice: string;
  terms: LegalDoc; // Terms of use
  privacy: LegalDoc; // Privacy policy
  medical: LegalDoc; // Medical disclaimer and how to use the health file
  community: LegalDoc; // Community guidelines (posts, groups, lost-pet notices, chat)
  ai: LegalDoc; // AI assistant: what it is, what it is not, what is sent to the model
  clinic: LegalDoc; // Terms for clinic staff using the clinic app
  /** The short "what happens with your data" summary shown before sign-up. */
  dataSummary: { title: string; items: { heading: string; text: string }[] };
}
