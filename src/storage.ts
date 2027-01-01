import type { Language } from "./types";

const SOLVED_KEY = "fifo:solved";
const CODE_PREFIX = "fifo:code:";
const LANG_PREFIX = "fifo:lang:";

export const DEFAULT_TEMPLATES: Record<Language, string> = {
  python: `import sys

def solve():
    data = sys.stdin.read().split()
    if not data:
        return
    

if __name__ == "__main__":
    solve()
`,
  cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    
    return 0;
}
`,
  java: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        
    }
}
`,
};

export function getSolvedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(SOLVED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function markSolved(fifoId: string): void {
  try {
    const set = getSolvedSet();
    set.add(fifoId);
    localStorage.setItem(SOLVED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedLang(fifoId: string): Language {
  try {
    const val = localStorage.getItem(`${LANG_PREFIX}${fifoId}`);
    if (val === "python" || val === "cpp" || val === "java") return val;
  } catch {
    // ignore
  }
  return "python";
}

export function saveLang(fifoId: string, lang: Language): void {
  try {
    localStorage.setItem(`${LANG_PREFIX}${fifoId}`, lang);
  } catch {
    // ignore
  }
}

export function loadSavedCode(fifoId: string, lang: Language): string {
  try {
    const val = localStorage.getItem(`${CODE_PREFIX}${fifoId}:${lang}`);
    if (val !== null) return val;
  } catch {
    // ignore
  }
  return DEFAULT_TEMPLATES[lang];
}

export function saveCode(fifoId: string, lang: Language, code: string): void {
  try {
    localStorage.setItem(`${CODE_PREFIX}${fifoId}:${lang}`, code);
  } catch {
    // ignore
  }
}
