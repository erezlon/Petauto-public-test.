import type { LegalTexts } from './types';

export const en: LegalTexts = {
  draftNotice:
    'This is a draft pending legal review; the test server holds test data only, so please do not enter real medical details.',

  terms: {
    title: 'Terms of Use',
    updated: '2026-10',
    intro:
      'These terms govern your use of the PetAuto app and services, operated by [COMPANY NAME], [COMPANY ADDRESS] ("PetAuto", "we"). By creating an account you agree to them and to the Privacy Policy. If you do not agree, please do not use the service.',
    sections: [
      {
        heading: 'What PetAuto is, and what it is not',
        body: [
          'PetAuto is a tool for keeping a health file for your pets, sharing it with veterinary clinics you choose, receiving care reminders, and taking part in a community of pet owners. Depending on the mode the service runs in, it may also offer a pet-supplies shop, membership plans and an AI assistant.',
          [
            'PetAuto is not a veterinary clinic and does not provide veterinary care, diagnosis or treatment.',
            'PetAuto is not an emergency service. In an emergency contact a clinic directly. We cannot promise that any clinic listed in the app is open or available.',
            'Clinics and veterinarians who use PetAuto are independent of us. Veterinary services are provided by them under the Veterinarians Law, 5751-1991, and on their own responsibility.',
          ],
        ],
      },
      {
        heading: 'Your account',
        body: [
          'You must be at least 18 years old to open an account, or use the service with the consent and supervision of a parent or guardian. You are responsible for keeping your password private and for everything done under your account. Please keep your details, and your pets’ details, accurate and up to date; reminders and clinic records depend on them.',
        ],
      },
      {
        heading: 'Acceptable use',
        body: [
          'You agree not to:',
          [
            'use the service for anything unlawful, or in a way that harms animals or people;',
            'enter false information into a health file, or into a lost-pet notice;',
            'access another person’s account or data, or try to bypass access controls;',
            'upload malicious code, scrape the service, or overload it;',
            'offer animals for sale, or use the community for unsolicited advertising.',
          ],
        ],
      },
      {
        heading: 'The health file and sharing with clinics',
        body: [
          'The health file belongs to you. You decide which clinics may view it and which may also write to it. When you give a clinic access, its staff can see the file and the contact details you entered, and verified veterinarians at that clinic can record visits and vaccinations. You can withdraw access at any time; the clinic keeps its own copy of records it created, as veterinary practice requires. Every view of your file is logged and you can see the log in the app.',
          'Records entered by you or by a clinic are personal data about you, the owner. They are not human health data within the meaning of the Protection of Privacy Law, but we protect them as sensitive data anyway.',
        ],
      },
      {
        heading: 'Community content and moderation',
        body: [
          'Posts, comments, group messages and lost-pet notices are visible to other users, and lost-pet notices are public. You keep the rights to what you post and give us a licence to display it in the service. You are responsible for your content. We may remove content and restrict accounts that breach the Community Guidelines, and we may be required to hand content over to the authorities when the law demands it.',
        ],
      },
      {
        heading: 'Shop and membership plans',
        body: [
          'When the shop is available: prices are shown in Israeli shekels (ILS) and include VAT. We ship within Israel only. Orders are subject to the Consumer Protection Law, 5741-1981. For a remote sale you may cancel within 14 days of receiving the goods (or of receiving the order confirmation, whichever is later), by notice to [SUPPORT E-MAIL], subject to the exceptions in that law, for example goods that can spoil or were made to order. Where the law allows, a cancellation fee of up to 5% of the price or ILS 100, whichever is lower, may apply.',
          'Membership plans are a membership benefit programme: they give discounts, services and other benefits listed in the plan. They are not an insurance contract, do not promise to cover veterinary costs, and are not regulated under the Supervision of Financial Services (Insurance) Law, 5741-1981. Any coverage estimate shown in the app is illustrative only. A plan can be cancelled under the same consumer rules as any ongoing transaction.',
        ],
      },
      {
        heading: 'Clinic billing and payment',
        body: [
          'A clinic may issue invoices and receipts to you through PetAuto for the veterinary services it provided. The clinic sets its prices; VAT in Israel (18%) is included where applicable. The clinic, not PetAuto, is the seller of veterinary services, and any complaint about the service or the amount is between you and the clinic. Online payment is processed by Stripe; your card details never reach PetAuto. Invoice data is kept for seven years as the Income Tax Ordinance and the bookkeeping regulations require, even if you delete your account.',
        ],
      },
      {
        heading: 'AI assistant',
        body: [
          'The AI assistant is optional and off until you turn it on. It gives general information based on your pet’s file; it does not diagnose, prescribe or replace a veterinarian, and its answers can be wrong. The separate AI Assistant notice explains what is sent to the model. You may withdraw your consent at any time under More, Privacy.',
        ],
      },
      {
        heading: 'Intellectual property',
        body: [
          'The app, its design, code, logos and texts belong to [COMPANY NAME] or its licensors. You may use the app for your personal, non-commercial purposes. City data in the app comes from GeoNames under the CC BY 4.0 licence.',
        ],
      },
      {
        heading: 'Limitation of liability',
        body: [
          'The service is provided as is. To the extent permitted by law, we are not liable for indirect or consequential loss, for the acts or omissions of clinics, trainers or other users, for a reminder that was missed because of wrong or missing data, or for downtime. Nothing in these terms limits liability that cannot be limited by law, including under the Consumer Protection Law.',
        ],
      },
      {
        heading: 'Termination',
        body: [
          'You can delete your account at any time from the app. We may suspend or close an account that breaches these terms, after notice where reasonable. On closure your data is handled as described in the Privacy Policy.',
        ],
      },
      {
        heading: 'Governing law and changes',
        body: [
          'These terms are governed by the laws of the State of Israel, and the competent courts in Tel Aviv-Jaffa have exclusive jurisdiction. We may update these terms; material changes will be announced in the app before they take effect, and continuing to use the service after that date means you accept them.',
        ],
      },
      {
        heading: 'Contact',
        body: ['[COMPANY NAME], [COMPANY ADDRESS]. Questions: [SUPPORT E-MAIL].'],
      },
    ],
  },

  privacy: {
    title: 'Privacy Policy',
    updated: '2026-10',
    intro:
      'This policy explains what personal data PetAuto collects, why, who sees it and what your rights are. The data controller is [COMPANY NAME], [COMPANY ADDRESS]. We follow the Protection of Privacy Law, 5741-1981 (including Amendment 13, in force since August 2025) and the Privacy Protection Regulations (Data Security), 5777-2017.',
    sections: [
      {
        heading: 'What we collect',
        body: [
          [
            'Account: name, e-mail, phone (optional), password (stored hashed), language and the consents you gave.',
            'Pets: name, species, breed, sex, date of birth, microchip number, photos.',
            'Health records: visits, diagnoses, treatments, vaccinations, weight and care tasks that you or clinics you shared with enter. A pet’s medical record is your personal data as its owner; it is not human health data.',
            'Location: only what you choose to share, for example a lost-pet notice or your city for finding a vet.',
            'Community: posts, comments, group messages, private messages and lost-pet notices.',
            'Shop and clinic billing: orders, delivery address, invoices and receipts, and payment status. Card details are handled by the payment provider (Stripe), not by us. Invoice data is kept for seven years under the Income Tax Ordinance and the bookkeeping regulations.',
            'Device and log data: app version, device type, IP address, error reports and access logs.',
          ],
        ],
      },
      {
        heading: 'Why, and the legal basis',
        body: [
          'We process data to provide the service you signed up for (keeping the health file, sharing with clinics, reminders, community, shop) and on the basis of your consent, which you give at sign-up and, separately, for the AI assistant. We also process data to keep the service secure and to meet legal obligations. We do not use your data for marketing by third parties.',
        ],
      },
      {
        heading: 'Who sees your data',
        body: [
          [
            'Clinics you shared your pet’s file with, for as long as the sharing is active. A clinic may also keep its own notes, follow-up tasks and recall reminders about you and your pet (its CRM); these are the clinic’s records, you can ask the clinic about them, and PetAuto does not use them for marketing.',
            'The AI provider, when a verified veterinarian at a clinic you shared with uses the triage assistant: photos, a description and the pet’s file are sent, without your name or contact details. See the AI Assistant notice.',
            'Other users: only what you post publicly or send to them. Lost-pet notices are public.',
            'Service providers acting for us: cloud hosting, e-mail delivery, the payment provider for the shop, and the AI provider only when you turn the assistant on. Each is bound by a data-processing agreement.',
            'Authorities, when the law requires it.',
          ],
          'We never sell personal data.',
        ],
      },
      {
        heading: 'Where it is stored',
        body: [
          'Data is stored on cloud hosting. The hosting region is still being decided and may be outside Israel; if it is, transfers will be made under the Privacy Protection (Transfer of Data to Databases Abroad) Regulations, 5761-2001, to a country with adequate protection or under contractual safeguards. This policy will be updated once the region is set.',
        ],
      },
      {
        heading: 'Retention and deletion',
        body: [
          'You can download a copy of all your data from More, Privacy. You can delete your account from the app; your data is erased within 30 days, except what we must keep by law (for example invoices) and anonymised statistics. Clinics keep their own copies of visit records they wrote, as the law and professional practice require; those records, and the clinic’s own notes and reminders about you, are then held by the clinic as its controller, not by us.',
        ],
      },
      {
        heading: 'Your rights',
        body: [
          'You have the right to see the data we hold about you, to correct it, to delete it, and to withdraw any consent you gave (including for the AI assistant) without affecting the rest of the service. Write to [PRIVACY CONTACT E-MAIL]; we answer within 30 days. You may also complain to the Privacy Protection Authority at the Ministry of Justice.',
        ],
      },
      {
        heading: 'Children',
        body: [
          'The service is meant for people aged 18 and over. A minor may use it with the consent and supervision of a parent or guardian. If we learn that an account was opened by a minor without such consent, we will delete it.',
        ],
      },
      {
        heading: 'Security',
        body: [
          [
            'Medical records are encrypted at rest; all traffic is encrypted in transit.',
            'Every view of a pet’s file is logged, and you can see who viewed it in the app.',
            'Access by staff is limited to what their role needs, and clinic staff see only files shared with their clinic.',
            'We apply the security measures required by the Data Security Regulations at the level that applies to our database, and will report a serious security incident to the Privacy Protection Authority and to you as the law requires.',
          ],
        ],
      },
      {
        heading: 'Cookies and analytics',
        body: [
          'The app uses only the local storage it needs to keep you logged in and to remember your settings. We do not use advertising trackers or third-party analytics. Crash reports contain technical details, not your health records.',
        ],
      },
      {
        heading: 'Changes to this policy',
        body: [
          'We may update this policy. Material changes will be shown in the app before they take effect, and where the law requires it we will ask for your consent again.',
        ],
      },
      {
        heading: 'Contact',
        body: [
          'Privacy questions and requests: [PRIVACY CONTACT E-MAIL]. Postal address: [COMPANY NAME], [COMPANY ADDRESS].',
        ],
      },
    ],
  },

  medical: {
    title: 'The Health File: What It Is and How to Use It',
    updated: '2026-10',
    intro:
      'The health file is kept by you and your clinics. It does not replace a veterinary examination. In an emergency contact a clinic directly; PetAuto does not provide emergency services and cannot promise a clinic is open.',
    sections: [
      {
        heading: 'Not veterinary advice',
        body: [
          'Everything in the app, including reminders, weight charts, care tasks and the AI assistant, is information to help you and your veterinarian. Only a licensed veterinarian can examine your pet, diagnose and treat. If your pet seems unwell, do not wait for a reminder; call a clinic.',
        ],
      },
      {
        heading: 'Keep the records accurate',
        body: [
          [
            'Enter dates, vaccines and weights as they really are. Clinics rely on what they see in the file.',
            'If a clinic entered something that looks wrong, ask that clinic to correct it; you can also add your own note.',
            'Keep the microchip number exact. It is how a clinic finds the file, and how a found pet is returned.',
          ],
        ],
      },
      {
        heading: 'Vaccine reminders',
        body: [
          'Reminders are calculated from the dates and intervals that were entered. If a vaccination was not recorded, or was recorded with the wrong date, the reminder will be wrong too. Your veterinarian decides the actual schedule for your pet.',
        ],
      },
      {
        heading: 'Weight and care tasks',
        body: [
          'Weight charts and care tasks (medication, grooming, feeding) are aids to your own routine. They do not detect illness and do not tell you whether a weight is healthy for your pet.',
        ],
      },
      {
        heading: 'Emergencies',
        body: [
          'The emergency list shows clinics that told us they offer emergency care, with the opening hours they gave. We do not verify in real time that a clinic is open or has capacity. Always call before travelling.',
        ],
      },
      {
        heading: 'Lost-pet notices',
        body: [
          'A lost-pet notice is public: anyone, including people without an account, can see the pet’s photo, description, the area you chose and the contact method you chose. Share only what you are comfortable making public, and close the notice when the pet is found.',
        ],
      },
    ],
  },

  community: {
    title: 'Community Guidelines',
    updated: '2026-10',
    intro:
      'The community (posts, comments, groups, chat and lost-pet notices) is for pet owners to help each other. These guidelines keep it safe and useful. They are part of the Terms of Use.',
    sections: [
      {
        heading: 'Be kind',
        body: [
          'Treat people the way you would want to be treated at the clinic waiting room. No harassment, threats, hate speech, or mocking of someone’s pet or choices.',
        ],
      },
      {
        heading: 'What is not allowed',
        body: [
          [
            'Offering animals for sale, trade or breeding. Adoption notices by recognised shelters may be allowed by moderators.',
            'Medical advice presented as professional, unless you are a licensed veterinarian and say so. Sharing your own experience is welcome; prescribing is not.',
            'Personal data of other people: names, phones, addresses, photos or documents of someone who did not agree to it. This includes screenshots of private chats.',
            'Cruelty, or content that encourages harm to animals.',
            'Spam, unsolicited advertising, scams, fundraising without permission.',
            'Content that is illegal, sexually explicit, or infringes someone’s rights.',
          ],
        ],
      },
      {
        heading: 'Lost-pet notices',
        body: [
          'Post only about a pet that is actually lost or found. Give accurate details and close the notice when it is resolved. Never post a reward you do not intend to pay. Do not use notices to find or pressure a specific person.',
        ],
      },
      {
        heading: 'Report and block',
        body: [
          'You can report any post or comment, and block any user; blocked users cannot message you or see your posts. Private messages cannot yet be reported to moderators, but blocking takes effect at once.',
        ],
      },
      {
        heading: 'What moderators do',
        body: [
          'Moderators review reported content and remove posts, comments, notices and group content that breach these guidelines. They may also edit a notice to remove personal data, close a group, or restrict posting. Moderators do not read your private messages.',
        ],
      },
      {
        heading: 'Consequences',
        body: [
          'A first breach usually means the content is removed and you are told why. Repeated or serious breaches (sale of animals, cruelty, harassment, impersonation) lead to a temporary or permanent restriction of community features, or closure of the account. Where the law requires it, we report to the authorities.',
        ],
      },
    ],
  },

  ai: {
    title: 'AI Assistant',
    updated: '2026-10',
    intro:
      'The AI assistant is an optional feature. It is off until you switch it on under More, Privacy, and you can switch it off again at any time. This notice explains what it does, what it does not do, and what is sent to the AI provider.',
    sections: [
      {
        heading: 'What the assistant does',
        body: [
          'It answers general questions about your pet based on the pet’s file (species, breed, age, recorded visits, vaccinations, weight) and the lifestyle details you give it: for example what a vaccine is for, how to prepare for a visit, or what to ask your vet about a change in weight.',
        ],
      },
      {
        heading: 'What it does not do',
        body: [
          [
            'It does not diagnose, prescribe, or recommend doses.',
            'It does not replace a veterinary examination, and it is not an emergency service.',
            'It does not see your clinic’s internal notes beyond what is in your file, and it does not contact anyone on your behalf.',
          ],
        ],
      },
      {
        heading: 'What is sent to the model',
        body: [
          'When you ask a question, the pet’s file and your question are sent to the AI provider (currently Anthropic) to produce the answer. Your name, e-mail, phone and address are not sent. The provider processes the data under a data-processing agreement and does not use it to train its models. Each use is recorded in your access log as an export, so you can see it.',
          'The provider’s servers may be outside Israel. Transfers are made under the Privacy Protection (Transfer of Data to Databases Abroad) Regulations, 5761-2001.',
        ],
      },
      {
        heading: 'Triage assistant for vets',
        body: [
          'The clinic app has a separate triage assistant for veterinarians. A verified, licensed veterinarian can send photos and a description of a patient to an AI model (Anthropic Claude) and get decision support: a summary, possible causes, an urgency estimate and suggested next steps.',
          [
            'It is available only to verified veterinarians, and only for pets whose owner shared the file with that clinic.',
            'What is sent: the photos, the description, and the pet’s file (species, breed, age, sex, weight, vaccinations, recent visits). The owner’s name and contact details are not sent.',
            'The provider does not train its models on this data under its API terms.',
            'The output is not a diagnosis. The veterinarian remains fully responsible for every clinical decision.',
            'The output is stored on the patient’s file, labelled as AI assistance, so the owner and the clinic can see it.',
          ],
        ],
      },
      {
        heading: 'Answers can be wrong',
        body: [
          'The model can be mistaken, outdated or confidently wrong. Treat its answers as a starting point for a conversation with your veterinarian, never as a decision. If something sounds urgent, contact a clinic.',
        ],
      },
      {
        heading: 'Your consent',
        body: [
          'Using the assistant requires a separate consent that you can withdraw at any time under More, Privacy. Withdrawing it stops any further sending of data; it does not affect the rest of the service. There is a daily limit on messages per user.',
        ],
      },
    ],
  },

  clinic: {
    title: 'Terms for Clinics and Clinic Staff',
    updated: '2026-10',
    intro:
      'These terms apply to veterinarians, clinic administrators and other staff who use PetAuto Clinic or the Clinic tab ("the clinic app"). They supplement the Terms of Use and the Privacy Policy. By using the clinic app you accept them on your own behalf and, if you are authorised to, on behalf of your clinic.',
    sections: [
      {
        heading: 'Professional use only',
        body: [
          'The clinic app is for professional use by the staff of a veterinary clinic. Each person uses their own account; accounts and passwords may not be shared.',
        ],
      },
      {
        heading: 'Who may do what',
        body: [
          [
            'Only veterinarians whose licence has been verified may record visits, diagnoses, treatments and vaccinations.',
            'Clinic administrators (managers, reception) may view patient files shared with the clinic, manage the team, and edit clinic details and hours; they may not record medical entries.',
            'A patient file can be opened only after the owner has shared it with the clinic. Looking up a microchip number without access shows only that the owner must share the file first.',
          ],
        ],
      },
      {
        heading: 'Licence verification',
        body: [
          'A veterinarian submits their licence number in the app. PetAuto verifies it against the register of the Ministry of Agriculture and Rural Development under the Veterinarians Law, 5751-1991, before enabling medical recording. You must tell us at once if your licence is suspended, revoked or lapses. Impersonating a veterinarian leads to immediate closure of the account and may be reported.',
        ],
      },
      {
        heading: 'The clinic is the controller of its own records',
        body: [
          'Records a clinic creates in PetAuto are also the clinic’s records. For those, the clinic is the data controller under the Protection of Privacy Law, 5741-1981, and is responsible for keeping them as the law and professional practice require, for its staff’s access, and for meeting its own obligations under the Privacy Protection Regulations (Data Security), 5777-2017. PetAuto acts as a processor for the clinic in respect of those records, and as controller for the owner’s account and file. A separate clinic agreement may set this out in more detail.',
        ],
      },
      {
        heading: 'Audit logging',
        body: [
          'Every opening of a patient file, every record written and every export is logged with the user, time and clinic. Owners can see who viewed their pet’s file. Logs are kept for the period required by the Data Security Regulations and may be shown to the clinic on request.',
        ],
      },
      {
        heading: 'Confidentiality',
        body: [
          'Owner contact details and patient files may be used only for treating the pet and for communication connected to that treatment. They may not be copied out of the app for marketing, shared with third parties, or kept after the clinic’s access ends, except in the clinic’s own records as required by law.',
        ],
      },
      {
        heading: 'Accuracy and responsibility',
        body: [
          'The veterinarian who records an entry is responsible for its accuracy and for the care given. PetAuto does not review medical entries. The clinic remains responsible for its own practice, licences and insurance.',
        ],
      },
      {
        heading: 'Billing through PetAuto',
        body: [
          'A clinic may issue invoices and receipts to owners through PetAuto. The clinic sets its own prices and is the seller of the veterinary services; PetAuto is a tool and is not a party to the sale. The clinic is responsible for the correctness of its invoices, for charging VAT (18%) where applicable, and for its own tax reporting. Online payment is processed by Stripe under its terms; card details never reach PetAuto. Invoice data is kept for seven years as the Income Tax Ordinance and the bookkeeping regulations require.',
        ],
      },
      {
        heading: 'Clinic notes and reminders (CRM)',
        body: [
          'The clinic may keep its own notes, follow-up tasks and recall reminders about patients and owners. These are the clinic’s records and the clinic is their controller; owners may ask the clinic about them. PetAuto does not use them for marketing and does not show them to other clinics.',
        ],
      },
      {
        heading: 'Triage assistant',
        body: [
          'A verified veterinarian may use the AI triage assistant for a patient whose owner shared the file with the clinic. Photos, the description and the pet’s file (not the owner’s name or contact details) are sent to the AI provider (Anthropic Claude), which does not train on the data under its API terms. The output is decision support only, not a diagnosis; the veterinarian remains fully responsible, and the output is saved on the patient’s file labelled as AI assistance.',
        ],
      },
      {
        heading: 'Fees',
        body: [
          'During the pilot there are no fees for clinics. Any future fees will be agreed in writing before they apply.',
        ],
      },
      {
        heading: 'Ending use',
        body: [
          'A clinic can ask to be removed from the directory, and staff can leave a clinic’s team, at any time. PetAuto may suspend access for breach of these terms. Contact: [SUPPORT E-MAIL].',
        ],
      },
    ],
  },

  dataSummary: {
    title: 'What happens with your data',
    items: [
      {
        heading: 'What we collect',
        text: 'Your account details, your pets’ details and photos, the health records you and your clinics enter, and what you post in the community.',
      },
      {
        heading: 'Why',
        text: 'To keep the health file, share it with clinics you choose, send reminders and run the community. Nothing is used for third-party marketing.',
      },
      {
        heading: 'Who sees it',
        text: 'Clinics you share with; other users see only what you post. Service providers (hosting, e-mail, payments, and the AI provider only if you turn it on) work for us under contract. We never sell data.',
      },
      {
        heading: 'AI triage at the clinic',
        text: 'If your clinic uses the AI triage assistant, photos and the health file may be sent to the AI provider, without your name or contact details.',
      },
      {
        heading: 'Where it is kept',
        text: 'On cloud hosting, encrypted. The region is still being decided and may be outside Israel.',
      },
      {
        heading: 'How to delete',
        text: 'Download a copy or delete your account from More, Privacy. Erasure within 30 days; clinics keep their own records as the law requires.',
      },
      {
        heading: 'Who to contact',
        text: '[PRIVACY CONTACT E-MAIL], or the Privacy Protection Authority if you are not satisfied.',
      },
    ],
  },
};
