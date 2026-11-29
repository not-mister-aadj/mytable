// Settings page copy (/jouw-tafel/instellingen), Dutch and English. Same
// house rules as the quiz: short, calm, no em dashes, no exclamation marks.

import type { Locale } from "@/i18n/config";

export type SettingsCopy = {
  metaTitle: string;
  title: string;
  back: string;
  close: string;
  saved: string;
  saveFailed: string;
  save: string;
  notSet: string;
  reservations: {
    title: string;
    none: string;
    choose: string;
    earlier: (n: number) => string;
    tableName: string;
    seats: (n: number) => string;
    code: string;
    detailTitle: string;
    date: string;
    time: string;
    city: string;
    seatsLabel: string;
    whereNote: string;
    change: string;
    changeLink: string;
    /** Self-service "verzetten" to the next Sunday (single seats). */
    reschedule: {
      button: string;
      confirm: (date: string, city: string, time: string) => string;
      confirmButton: string;
      cancelButton: string;
      busy: string;
      tooLate: string;
      none: (city: string) => string;
      done: (date: string) => string;
      failed: string;
      changed: string;
      questions: string;
    };
  };
  tabs: { reserveringen: string; vrienden: string; voorkeuren: string; account: string };
  groups: { tafel: string; zondag: string; aanTafel: string; binnenkort: string; notifications: string; account: string; help: string };
  /** The profile photo on top of settings. */
  photo: { add: string; change: string; remove: string; removed: string; note: string };
  /** "Aan tafel": the seating questions, kept for every next Sunday. */
  intro: {
    note: string;
    askMeAbout: string;
    askMeAboutPlaceholder: string;
    favoriteSpot: string;
    favoriteSpotPlaceholder: string;
    intoNow: string;
    intoNowPlaceholder: string;
  };
  /** The age answer as a value next to "Leeftijd aan tafel" (the quiz's own
   * "Ja, graag" answers a question the row does not ask). */
  ageValue: { yes: string; no: string };
  rows: {
    stad: string;
    leeftijd: string;
    gender: string;
    tafeltype: string;
    taal: string;
    gezelschap: string;
    wie: string;
    zoekt: string;
    wijn: string;
    gesprek: string;
    dieet: string;
    formats: string;
  };
  notifications: { label: string; note: string };
  account: {
    name: string;
    email: string;
    birthDate: string;
    gender: string;
    locked: string;
    lockedNote: string;
    lockedLink: string;
    siteLanguage: string;
  };
  help: { faq: string; contact: string; terms: string; privacy: string };
  logOut: string;
  loggingOut: string;
  deleteAccount: string;
  delete: {
    title: string;
    body: string;
    booking: (date: string) => string;
    legal: string;
    confirm: string;
    busy: string;
    cancel: string;
    failed: string;
  };
  deletedNotice: string;
  /** Toasts after tapping our email address (it is copied, not opened). */
  emailCopied: string;
  emailCopyFailed: (email: string) => string;
};

const nl: SettingsCopy = {
  metaTitle: "Instellingen · MyTable",
  title: "Instellingen",
  back: "Terug",
  close: "Sluiten",
  saved: "Opgeslagen",
  saveFailed: "Dat lukte niet. Probeer het nog een keer.",
  save: "Opslaan",
  notSet: "Nog niet ingevuld",
  reservations: {
    title: "Mijn reserveringen",
    none: "Nog geen reserveringen.",
    choose: "Kies je zondag",
    earlier: (n) => `Eerdere (${n})`,
    tableName: "Sunday Social",
    seats: (n) => (n === 1 ? "1 plek" : `${n} plekken`),
    code: "Boekingscode",
    detailTitle: "Je reservering",
    date: "Datum",
    time: "Tijd",
    city: "Stad",
    seatsLabel: "Plekken",
    whereNote: "Waar precies, hoor je een week van tevoren.",
    change: "Verzetten kan gratis tot 7 dagen vooraf. Verzetten of annuleren? Stuur ons een berichtje.",
    changeLink: "Kopieer ons e-mailadres",
    reschedule: {
      button: "Verzetten naar de volgende zondag",
      confirm: (date, city, time) => `Je reservering gaat naar ${date} in ${city}, om ${time}.`,
      confirmButton: "Verzetten",
      cancelButton: "Annuleren",
      busy: "Verzetten",
      tooLate: "Verzetten kan tot 7 dagen vooraf.",
      none: (city) => `Er is nog geen volgende zondag in ${city}. Mail ons, dan zoeken we samen een oplossing.`,
      done: (date) => `Verzet naar ${date}.`,
      failed: "Verzetten lukte niet. Probeer het nog een keer.",
      changed: "De volgende zondag is net veranderd. Kijk nog een keer.",
      questions: "Vragen over je reservering? Stuur ons een berichtje.",
    },
  },
  tabs: { reserveringen: "Boekingen", vrienden: "Vrienden", voorkeuren: "Voorkeuren", account: "Account" },
  groups: {
    tafel: "Met wie je aan tafel zit",
    zondag: "Waarom je komt",
    aanTafel: "Over jou",
    binnenkort: "Binnenkort bij MyTable",
    notifications: "Meldingen",
    account: "Account",
    help: "Hulp",
  },
  ageValue: { yes: "Rond mijn leeftijd", no: "Maakt niet uit" },
  rows: {
    stad: "Steden",
    leeftijd: "Leeftijd aan tafel",
    gender: "Gender",
    tafeltype: "Mixed of ladies only",
    taal: "Taal aan tafel",
    gezelschap: "Ik kom",
    wie: "Ik neem mee",
    zoekt: "Ik kom voor",
    wijn: "Ik drink graag",
    gesprek: "Aan tafel ben ik",
    dieet: "Dieetwensen",
    formats: "Ook interesse in",
  },
  photo: {
    add: "Voeg een foto toe",
    change: "Wijzig foto",
    remove: "Verwijder",
    removed: "Foto verwijderd",
    note: "Alleen gasten van dezelfde middag zien je foto, als ze na afloop kiezen wie ze terug willen zien. Zo herkennen ze je meteen.",
  },
  intro: {
    note: "Je tafelgenoten zien dit. We gebruiken het bij elke volgende zondag.",
    askMeAbout: "Vraag me over",
    askMeAboutPlaceholder: "bijv. mijn reis naar Japan",
    favoriteSpot: "Favoriete plek",
    favoriteSpotPlaceholder: "bijv. een café, restaurant of park",
    intoNow: "Waar ik nu into ben",
    intoNowPlaceholder: "bijv. padel, een serie, Spaans leren",
  },
  notifications: {
    label: "Mail me over nieuwe tafels in mijn steden",
    note: "Mails over je eigen reserveringen krijg je altijd.",
  },
  account: {
    name: "Voornaam",
    email: "E-mailadres",
    birthDate: "Geboortedatum",
    gender: "Gender",
    locked: "Kan niet aangepast worden",
    lockedNote: "Klopt dit niet? Mail ons:",
    lockedLink: "Kopieer e-mailadres",
    siteLanguage: "Taal van de site",
  },
  help: { faq: "Veelgestelde vragen", contact: "Contact", terms: "Algemene voorwaarden", privacy: "Privacybeleid" },
  logOut: "Uitloggen",
  loggingOut: "Uitloggen...",
  deleteAccount: "Account verwijderen",
  delete: {
    title: "Account verwijderen?",
    body: "Je account en al je antwoorden en voorkeuren worden verwijderd. Dit kan niet ongedaan worden gemaakt.",
    booking: (date) =>
      `Je reservering op ${date} blijft staan. Wil je die annuleren of verzetten, stuur ons dan een berichtje.`,
    legal: "Sommige gegevens, zoals je boekingen en betalingen, bewaren we zolang de wet dat voorschrijft.",
    confirm: "Account verwijderen",
    busy: "Even geduld...",
    cancel: "Annuleren",
    failed: "Dat lukte niet. Probeer het nog een keer of stuur ons een berichtje.",
  },
  deletedNotice: "Je account is verwijderd.",
  emailCopied: "E-mailadres gekopieerd",
  emailCopyFailed: (email) => `Kopiëren lukte niet. Ons adres is ${email}`,
};

const en: SettingsCopy = {
  metaTitle: "Settings · MyTable",
  title: "Settings",
  back: "Back",
  close: "Close",
  saved: "Saved",
  saveFailed: "That didn't work. Please try again.",
  save: "Save",
  notSet: "Not filled in yet",
  reservations: {
    title: "My reservations",
    none: "No reservations yet.",
    choose: "Choose your Sunday",
    earlier: (n) => `Earlier (${n})`,
    tableName: "Sunday Social",
    seats: (n) => (n === 1 ? "1 seat" : `${n} seats`),
    code: "Booking code",
    detailTitle: "Your reservation",
    date: "Date",
    time: "Time",
    city: "City",
    seatsLabel: "Seats",
    whereNote: "You'll hear exactly where a week before.",
    change: "Rescheduling is free up to 7 days ahead. Want to reschedule or cancel? Send us a message.",
    changeLink: "Copy our email address",
    reschedule: {
      button: "Move to the next Sunday",
      confirm: (date, city, time) => `Your booking moves to ${date} in ${city}, at ${time}.`,
      confirmButton: "Move",
      cancelButton: "Cancel",
      busy: "Moving",
      tooLate: "Moving is possible up to 7 days before.",
      none: (city) => `There is no next Sunday in ${city} yet. Email us and we will find a solution together.`,
      done: (date) => `Moved to ${date}.`,
      failed: "Moving did not work. Please try again.",
      changed: "The next Sunday just changed. Please take another look.",
      questions: "Questions about your booking? Send us a message.",
    },
  },
  tabs: { reserveringen: "Bookings", vrienden: "Friends", voorkeuren: "Preferences", account: "Account" },
  groups: {
    tafel: "Who you sit with",
    zondag: "Why you come",
    aanTafel: "About you",
    binnenkort: "Coming soon at MyTable",
    notifications: "Notifications",
    account: "Account",
    help: "Help",
  },
  ageValue: { yes: "Around my age", no: "No preference" },
  rows: {
    stad: "Cities",
    leeftijd: "Age at the table",
    gender: "Gender",
    tafeltype: "Mixed or ladies only",
    taal: "Language at the table",
    gezelschap: "I come",
    wie: "I bring",
    zoekt: "I come for",
    wijn: "I like to drink",
    gesprek: "At the table I am",
    dieet: "Dietary wishes",
    formats: "Also interested in",
  },
  photo: {
    add: "Add a photo",
    change: "Change photo",
    remove: "Remove",
    removed: "Photo removed",
    note: "Only guests of the same afternoon see your photo, when they pick who they would like to see again afterwards. It helps them recognise you.",
  },
  intro: {
    note: "Your table sees this. We use it for every next Sunday.",
    askMeAbout: "Ask me about",
    askMeAboutPlaceholder: "e.g. my trip to Japan",
    favoriteSpot: "Favourite spot",
    favoriteSpotPlaceholder: "e.g. a café, restaurant or park",
    intoNow: "What I'm into right now",
    intoNowPlaceholder: "e.g. padel, a series, learning Spanish",
  },
  notifications: {
    label: "Email me about new tables in my cities",
    note: "You always get emails about your own reservations.",
  },
  account: {
    name: "First name",
    email: "Email address",
    birthDate: "Date of birth",
    gender: "Gender",
    locked: "Can't be changed",
    lockedNote: "Not right? Email us:",
    lockedLink: "Copy email address",
    siteLanguage: "Site language",
  },
  help: { faq: "Frequently asked questions", contact: "Contact", terms: "Terms and conditions", privacy: "Privacy policy" },
  logOut: "Log out",
  loggingOut: "Logging out...",
  deleteAccount: "Delete account",
  delete: {
    title: "Delete your account?",
    body: "Your account and all your answers and preferences will be deleted. This can't be undone.",
    booking: (date) =>
      `Your reservation on ${date} stays as it is. If you want to cancel or reschedule it, send us a message.`,
    legal: "Some details, such as your bookings and payments, are kept for as long as the law requires.",
    confirm: "Delete account",
    busy: "One moment...",
    cancel: "Cancel",
    failed: "That didn't work. Please try again or send us a message.",
  },
  deletedNotice: "Your account has been deleted.",
  emailCopied: "Email address copied",
  emailCopyFailed: (email) => `Copying didn't work. Our address is ${email}`,
};

export function getSettingsCopy(locale: Locale): SettingsCopy {
  return locale === "en" ? en : nl;
}
