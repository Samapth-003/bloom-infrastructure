/** English text is the key. A missing translation shows in English. */
import { storage } from "./shared/bloom-ui.js";

const hi = {
  Market: "बाज़ार", Functions: "सुविधाएँ", Calendar: "कैलेंडर", Messages: "संदेश", Manage: "प्रबंधन", Settings: "सेटिंग", "Main menu": "मुख्य मेनू",
  "Find a company": "कंपनी खोजें", "No company matches": "कोई कंपनी नहीं मिली", "Skip to content": "सीधे सामग्री पर जाएँ",
  "Market open": "बाज़ार खुला है", "Pre-open session": "प्री-ओपन सत्र", "Closing auction": "क्लोज़िंग ऑक्शन", "Post-close session": "पोस्ट-क्लोज़ सत्र", "Market closed": "बाज़ार बंद है", "Special session today": "आज विशेष सत्र है", "Market hours not known": "बाज़ार का समय उपलब्ध नहीं",
  "Opens {when}": "{when} को खुलेगा", "Until {when}": "{when} तक", "Trading": "कारोबार", "Pre-open": "प्री-ओपन", "Post-close": "पोस्ट-क्लोज़", "F&O until {time}": "F&O {time} तक", Now: "अभी",
  "{name}, times not announced": "{name}, समय अभी घोषित नहीं", "Next session, {date}": "अगला सत्र, {date}", "Today, {date}": "आज, {date}", Weekend: "सप्ताहांत",
  Watchlist: "वॉचलिस्ट", "Add to watchlist": "वॉचलिस्ट में जोड़ें", "Remove from watchlist": "वॉचलिस्ट से हटाएँ", Company: "कंपनी", Price: "भाव", Change: "बदलाव", "Your watchlist is empty. Find a company above and add it.": "आपकी वॉचलिस्ट खाली है। ऊपर कंपनी खोजकर जोड़ें।",
  News: "समाचार", "Coming up": "आगे क्या है", "Latest news": "ताज़ा समाचार", "No news yet.": "अभी कोई समाचार नहीं।", "Nothing scheduled.": "कोई कार्यक्रम तय नहीं।",
  Open: "खुला", High: "उच्चतम", Low: "न्यूनतम", "Previous close": "पिछला बंद", Volume: "मात्रा", "1 day": "1 दिन", "1 month": "1 माह", "3 months": "3 माह", "All": "सभी", "No prices yet.": "अभी कोई भाव नहीं।",
  Results: "नतीजे", Quarter: "तिमाही", Revenue: "आय", Profit: "लाभ", Margin: "मार्जिन", "Debt to equity": "ऋण/इक्विटी", "No results yet.": "अभी कोई नतीजे नहीं।", Shareholding: "शेयरधारिता", Promoters: "प्रमोटर", "Foreign investors (FPI)": "विदेशी निवेशक (FPI)", "Domestic institutions (DII)": "घरेलू संस्थाएँ (DII)", "Public and others": "जनता और अन्य", "No shareholding yet.": "अभी शेयरधारिता उपलब्ध नहीं।",
  Research: "शोध", "No research yet.": "अभी कोई शोध नहीं।", "Supply chain": "आपूर्ति श्रृंखला", Suppliers: "आपूर्तिकर्ता", Customers: "ग्राहक", "No supply links yet.": "अभी कोई आपूर्ति संबंध नहीं।", "Company events": "कंपनी के कार्यक्रम", Discuss: "चर्चा करें",
  "Live": "लाइव", "Delayed": "विलंबित", "At last close": "पिछले बंद पर", "Current": "वर्तमान", "Out of date": "पुराना", "Sample data": "नमूना डेटा", "Time not known": "समय ज्ञात नहीं",
  "Not connected": "जुड़ा नहीं", Offline: "बंद", Ready: "तैयार", "Needs attention": "ध्यान दें", "Try again": "फिर कोशिश करें",
  "{title} is not connected, so this part is empty.": "{title} जुड़ा नहीं है, इसलिए यह हिस्सा खाली है।", "{title} is not responding. Showing what was saved on {when}.": "{title} जवाब नहीं दे रहा। {when} को सहेजा गया डेटा दिख रहा है।",
  "Loading…": "लोड हो रहा है…", "Sign in": "साइन इन करें", "Sign out": "साइन आउट करें", Name: "नाम", Password: "पासवर्ड", "Current password": "मौजूदा पासवर्ड", "New password": "नया पासवर्ड", "Change password": "पासवर्ड बदलें", "Password changed. Other devices are signed out.": "पासवर्ड बदल गया। बाकी डिवाइस साइन आउट हो गए।",
  Language: "भाषा", Appearance: "रूप", "Same as device": "डिवाइस के अनुसार", Light: "हल्का", Dark: "गहरा", Account: "खाता", Display: "डिस्प्ले",
  "Write a message": "संदेश लिखें", Send: "भेजें", "No messages in this room yet.": "इस कक्ष में अभी कोई संदेश नहीं।", "Your account can read messages but not post.": "आपका खाता संदेश पढ़ सकता है, भेज नहीं सकता।", "Choose a room": "कक्ष चुनें",
  "Exchange holidays": "एक्सचेंज की छुट्टियाँ", "Trading hours": "कारोबार का समय", Date: "तारीख", Day: "दिन", Holiday: "छुट्टी", Session: "सत्र", Time: "समय",
  "Republic Day": "गणतंत्र दिवस", "Id-Ul-Fitr": "ईद-उल-फ़ित्र", Holi: "होली", "Good Friday": "गुड फ़्राइडे", "Dr. Baba Saheb Ambedkar Jayanti": "डॉ. बाबासाहेब आंबेडकर जयंती", "Shri Ram Navami": "श्री राम नवमी", "Shri Mahavir Jayanti": "श्री महावीर जयंती", "Bakri Id": "बकरीद", Muharram: "मुहर्रम", "Diwali Laxmi Pujan": "दिवाली लक्ष्मी पूजन", "Muhurat trading": "मुहूर्त कारोबार",
  "Market data": "बाज़ार भाव", "Company results": "कंपनी नतीजे", "Technical analysis": "तकनीकी विश्लेषण", "Stock screener": "शेयर स्क्रीनर", "Company valuation": "कंपनी मूल्यांकन", Portfolio: "पोर्टफ़ोलियो", Risk: "जोखिम", Economy: "अर्थव्यवस्था", Ownership: "स्वामित्व", "Research library": "शोध संग्रह", Bonds: "बॉन्ड", Derivatives: "डेरिवेटिव", Currencies: "मुद्राएँ", Commodities: "कमोडिटी", "Corporate events": "कॉर्पोरेट कार्यक्रम", "News analytics": "समाचार विश्लेषण", "Team messages": "टीम संदेश", Alerts: "अलर्ट", "Excel and API": "Excel और API", "Research search": "शोध खोज",
  "Available now": "अभी उपलब्ध", "Not online yet": "अभी ऑनलाइन नहीं", "Opens in a new tab": "नए टैब में खुलता है", "All functions": "सभी सुविधाएँ", "View on GitHub": "GitHub पर देखें", Back: "वापस",
};
export const LANGS = { en: "English", hi: "हिन्दी" };
let lang = LANGS[storage.get("lang")] ? storage.get("lang") : "en";
document.documentElement.lang = lang;
export const getLang = () => lang;
export function setLang(next) {
  lang = LANGS[next] ? next : "en";
  storage.set("lang", lang);
  document.documentElement.lang = lang;
}
export function t(text, values = {}) {
  const found = lang === "hi" ? hi[text] ?? text : text;
  return found.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? "");
}
const cache = new Map();
/** style: day (4 Jan 2027), weekday (Mon, 4 Jan), stamp (4 Jan, 09:15), time (09:15) */
export function when(value, style = "stamp") {
  const time = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(time)) return "–";
  const k = lang + style;
  if (!cache.has(k)) cache.set(k, new Intl.DateTimeFormat(lang === "hi" ? "hi-IN-u-nu-latn" : "en-IN", {
    timeZone: "Asia/Kolkata",
    ...{ day: { day: "numeric", month: "short", year: "numeric" }, weekday: { weekday: "short", day: "numeric", month: "short" }, stamp: { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, time: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, dayname: { weekday: "long" } }[style],
  }));
  return cache.get(k).format(time);
}
