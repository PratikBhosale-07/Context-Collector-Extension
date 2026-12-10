// Small invented chats used by the trimmer tests. They contain no real conversations.
const msg = (index, role, markdown, attachments = []) => ({ index, role, markdown, attachments });

const helpers = Array.from({ length: 11 }, (_, i) => `def helper_${i}(value):
    cleaned = str(value).strip().lower()
    if not cleaned:
        return None
    parts = cleaned.split("_")
    return "-".join(parts) + "${i}"
`).join('\n');

const code = (version) => `\`\`\`python
import os
import shutil
from datetime import datetime

${helpers}

def new_name(path):
    stamp = datetime.fromtimestamp(os.path.getmtime(path)).strftime("%Y-%m-%d_%H%M%S")
    ext = os.path.splitext(path)[1]
    return stamp + ext
${version}
def rename_all(folder):
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            os.rename(path, os.path.join(folder, new_name(path)))
\`\`\``;

export const codingChat = [
  msg(1, 'user', "I'm building a small Python script that renames my photos by date. It must not use any external libraries. Can you help me write it?"),
  msg(2, 'assistant', `Sure. Here is a first version that renames every file in a folder.\n\n${code('# version 1')}\n\nIt reads the modified time of each file and uses it as the new name.`),
  msg(3, 'user', "Let's use the datetime module and keep the original file extension."),
  msg(4, 'assistant', `Done. This version keeps the extension.\n\n${code('# version 2: keeps extension')}\n\nThe extension is read with os.path.splitext.`),
  msg(5, 'user', "I ran it and got an error: PermissionError when renaming. It doesn't work on my Windows laptop because the file is open in another program."),
  msg(6, 'assistant', `That error happens because Windows locks files that are open. We should close the file before renaming it.\n\n${code('# version 3: closes the file first')}\n\nTry closing the photo viewer and run it again.`),
  msg(7, 'user', 'Good, it works now. Always keep a backup copy of the originals, never delete anything.'),
  msg(8, 'assistant', `I added a backup step so the originals are copied first.\n\n${code('# version 4: backup copy with shutil.copy2')}\n\nThe backup goes into a folder called originals.`),
  msg(9, 'user', 'Now add a dry-run option that only prints the new names.'),
  msg(10, 'assistant', `Here is the final version with a dry-run flag.\n\n${code('# version 5: dry run flag')}\n\nRun it with the --dry-run option to preview the names. Do you want the script to also skip files that were already renamed?`),
];

export const hinglishChat = [
  msg(1, 'user', 'Mujhe ek college project ke liye HRM report banana hai, quality of work life par. Yeh kaise karna chahiye?'),
  msg(2, 'assistant', 'Theek hai, main ek simple structure suggest karta hoon. Pehle introduction, phir literature review, phir survey ka analysis aur last mein conclusion likhenge.'),
  msg(3, 'user', 'Report mein sirf 5 chapters chahiye, zyada nahi karna. Hamesha simple language use karo.'),
  msg(4, 'assistant', 'Samajh gaya. Main 5 chapters ka outline banata hoon aur simple language rakhunga. Chapter 3 mein survey ka data aayega.'),
  msg(5, 'user', 'Chalo isko final karo, chapter 3 mein survey results rakhenge kyunki seniors ki report mein bhi yahi tha.'),
  msg(6, 'assistant', 'Final outline: 1) Introduction 2) Literature review 3) Survey results 4) Findings 5) Conclusion. Kya aap chahte hain ki main chapter 1 likhna shuru karun?'),
  msg(7, 'user', 'Yeh wala outline nahi chala, galat format hai. Phir se banao.'),
];

// A long chat with many exchanges about different topics, to test the size limits.
export function longChat(exchanges = 80) {
  const topics = ['database design', 'login screen', 'payment flow', 'email templates', 'search ranking', 'report export', 'mobile layout', 'caching'];
  const out = [msg(1, 'user', 'We are building a small web shop and I want to plan it step by step. Please keep answers practical.')];
  let n = 2;
  for (let i = 0; i < exchanges; i++) {
    const t = topics[i % topics.length];
    out.push(msg(n++, 'assistant', `Let's look at the ${t}. First, decide what the ${t} must do for a customer. Then list the screens and data involved. ${'It helps to write each step as one short sentence so the team can review it quickly. '.repeat(6)}\n\n## ${t} checklist\n- Define the goal of the ${t}\n- List the data it needs\n- Decide who can change it\n\nWhich part of the ${t} should we do first?`));
    out.push(msg(n++, 'user', i === 30 ? "Let's go with PostgreSQL for the database because it handles orders well." : i === 50 ? "That did not work, the cache keeps returning old prices. It is wrong." : `Okay, for the ${t} please make it simple and explain the first step in detail.`));
  }
  return out;
}

export { msg };
