import type { Language } from './types';

export const languageOptions: Language[] = ['C++20', 'Python 3', 'Rust', 'Java 21'];

export function detectMultiTest(statement?: string, inputFormat?: string): boolean {
  const text = `${inputFormat ?? ''}\n${statement ?? ''}`;
  if (!text.trim()) return false;
  return /\b(?:number of test ?cases|first line (?:of (?:the )?input )?contains (?:a single integer )?[tT]\b|each test ?case|multiple test ?cases|T\s+test ?cases|t\s+test ?cases)\b/i.test(
    text,
  );
}

export const templates: Record<Language, string> = {
  'C++20': `#include <bits/stdc++.h>
using namespace std;

void solve() {
    // Read input and solve.
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    solve();
    return 0;
}`,
  'Python 3': `import sys

def solve():
    data = sys.stdin.buffer.read().split()
    if not data:
        return
    # Parse input and solve.

if __name__ == "__main__":
    solve()`,
  Rust: `use std::io::{self, Read};

fn solve(input: &str) {
    // Parse input and solve.
    let _ = input;
}

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    solve(&input);
}`,
  'Java 21': `import java.io.*;
import java.util.*;

public class Main {
    static void solve(FastScanner fs) throws Exception {
        // Read input and solve.
    }

    public static void main(String[] args) throws Exception {
        FastScanner fs = new FastScanner(System.in);
        solve(fs);
    }

    static class FastScanner {
        private final BufferedReader br;
        private StringTokenizer st;
        FastScanner(InputStream in) { br = new BufferedReader(new InputStreamReader(in)); }
        String next() throws IOException {
            while (st == null || !st.hasMoreTokens()) {
                String line = br.readLine();
                if (line == null) return null;
                st = new StringTokenizer(line);
            }
            return st.nextToken();
        }
        int nextInt() throws IOException { return Integer.parseInt(next()); }
        long nextLong() throws IOException { return Long.parseLong(next()); }
    }
}`,
};

export function getStarterTemplate(language: Language, isMultiTest: boolean): string {
  if (!isMultiTest) return templates[language];
  if (language === 'C++20') {
    return `#include <bits/stdc++.h>
using namespace std;

void solve() {
    // Solve one test case.
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t;
    if (!(cin >> t)) return 0;
    while (t--) solve();
    return 0;
}`;
  }
  if (language === 'Python 3') {
    return `import sys

def main():
    data = sys.stdin.buffer.read().split()
    if not data:
        return
    it = iter(data)
    t = int(next(it))
    out = []
    for _ in range(t):
        # Solve one test case.
        pass
    if out:
        sys.stdout.write("\\n".join(out) + "\\n")

if __name__ == "__main__":
    main()`;
  }
  if (language === 'Java 21') {
    return `import java.io.*;
import java.util.*;

public class Main {
    static void solve(FastScanner fs, StringBuilder out) throws Exception {
        // Solve one test case.
    }

    public static void main(String[] args) throws Exception {
        FastScanner fs = new FastScanner(System.in);
        String first = fs.next();
        if (first == null) return;
        int t = Integer.parseInt(first);
        StringBuilder out = new StringBuilder();
        while (t-- > 0) solve(fs, out);
        System.out.print(out);
    }

    static class FastScanner {
        private final BufferedReader br;
        private StringTokenizer st;
        FastScanner(InputStream in) { br = new BufferedReader(new InputStreamReader(in)); }
        String next() throws IOException {
            while (st == null || !st.hasMoreTokens()) {
                String line = br.readLine();
                if (line == null) return null;
                st = new StringTokenizer(line);
            }
            return st.nextToken();
        }
        int nextInt() throws IOException { return Integer.parseInt(next()); }
        long nextLong() throws IOException { return Long.parseLong(next()); }
    }
}`;
  }
  if (language === 'Rust') {
    return `use std::io::{self, Read, Write};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut it = input.split_whitespace();
    let Some(t_str) = it.next() else { return };
    let t: usize = t_str.parse().unwrap();
    let mut out = String::new();
    for _ in 0..t {
        // Solve one test case.
    }
    print!("{out}");
    let _ = io::stdout().flush();
}`;
  }
  return templates[language];
}
