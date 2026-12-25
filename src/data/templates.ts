import type { Language } from './types';

export const languageOptions: Language[] = ['C++20', 'Python 3', 'Rust', 'Java 21'];

export const templates: Record<Language, string> = {
  'C++20': `#include <bits/stdc++.h>
using namespace std;

void solve() {
    // Read input and solve one test case.
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    cin >> t;
    while (t--) solve();
    return 0;
}`,
  'Python 3': `import sys

def solve():
    # Read input and solve one test case.
    pass

def main():
    data = sys.stdin.buffer.read().split()
    if not data:
        return
    # Parse input here.
    solve()

if __name__ == "__main__":
    main()`,
  Rust: `use std::io::{self, Read};

fn solve() {
    // Read input and solve one test case.
}

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    solve();
}`,
  'Java 21': `import java.io.*;
import java.util.*;

public class Main {
    static void solve(FastScanner fs) throws Exception {
        // Read input and solve one test case.
    }

    public static void main(String[] args) throws Exception {
        FastScanner fs = new FastScanner(System.in);
        solve(fs);
    }

    static class FastScanner {
        private final Scanner scanner;
        FastScanner(InputStream in) { scanner = new Scanner(in); }
        String next() { return scanner.next(); }
        int nextInt() { return scanner.nextInt(); }
    }
}`,
};
