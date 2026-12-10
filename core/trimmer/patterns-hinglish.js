// Phrases for Hinglish (Hindi written in English letters). Spellings vary a lot
// ("nahi", "nahin", "nhi"), so each phrase lists the common spellings.
export const HINGLISH = {
  decision: [
    /\b(yahi|yehi|isi|isko|isse|yeh|ye) (final|rakho|rakh|karo|kro|use karo|chalega|theek|thik)\b/i,
    /\b(final|finalize|finalise) (kar|karo|kro|kardo|kar do|hai|h)\b/i,
    /\b(chalo|chlo) .{0,30}(karte|krte|karenge|krenge|use|se)\b/i,
    /\b(haan|han|ha|ok|okay|theek|thik) (kar do|kardo|karo|kro|chalega|chalo)\b/i,
    /\b(hum|hm|main|mai|mein) .{0,25}(use karenge|use krenge|lenge|rakhenge|banayenge|banaenge)\b/i,
    /\b(yeh|ye|yahi|wahi) (wala|vala) (theek|thik|final|chalega)\b/i,
  ],
  constraint: [
    /\b(mat|nahi|nahin|nhi|nai) (karna|krna|karo|kro|use|lagana|dalna|chahiye|chahie)\b/i,
    /\b(sirf|sirph|bas|keval) .{0,30}(hi |chahiye|karna|krna|use)/i,
    /\b(hamesha|hmesha|zaroor|zarur|jarur|compulsory)\b/i,
    /\b(chahiye|chahie|chaiye|karna hai|krna hai|karna padega|krna pdega|hona chahiye|rakhna hai)\b/i,
    /\b(kabhi nahi|kabhi nhi|bilkul nahi|bilkul nhi)\b/i,
  ],
  rejected: [
    /\b(nahi|nahin|nhi) (chala|chal raha|chal rha|ho raha|hua|kaam kar raha|kam kar raha|mil raha)\b/i,
    /\b(kaam|kam) (nahi|nhi)\b/i,
    /\b(galat|glt)\b/i,
    /\b(error|problem|issue|bug) (aa raha|a raha|aaya|aa rha)\b/i,
    /\b(isko|ise) (hata|hatao|remove|delete)\b/i,
  ],
  request: [
    /\b(mujhe|mjhe|muje|mere liye|meri) .{0,40}(chahiye|chahie|banana|bana do|batao|bta do|samjhao|smjhao)\b/i,
    /\b(batao|bataiye|bta do|samjhao|smjhao|bana do|banao|likho|likh do|dikhao|dikha do)\b/i,
  ],
  reason: [/\b(kyunki|kyuki|isliye|islie|is wajah se)\b/i],
};

// Common Hinglish words, used to notice that a chat mixes Hindi and English.
export const HINGLISH_WORDS = new Set(
  'hai hain nahi nahin nhi kya kaise kese karo kro karna krna mujhe mjhe mera meri mere aap tum yeh ye woh wo bhi toh mein ko se ka ki ke hum hamare chahiye accha acha thik theek kuch bahut bohot abhi phir lekin par isko usko isme kyun kyu matlab samajh batao bata dikha karke hoga hogi raha rahi rha rhi wala wali vala tha thi aur ya jab tab agar magar sirf bas'.split(' ')
);
