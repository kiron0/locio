import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, describe, expect, it } from "vitest";
import { removeCommentsFromFile } from "../../src/utils/formatting/index.js";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "locio-spans-"));

function strip(name: string, source: string) {
  const filePath = path.join(directory, name);
  fs.writeFileSync(filePath, source);
  const result = removeCommentsFromFile(filePath);
  return { output: fs.readFileSync(filePath, "utf-8"), result };
}

afterAll(() => fs.rmSync(directory, { recursive: true, force: true }));

describe("comment removal", () => {
  it.each([
    ["jsx url", "a.tsx", "const a = <p>Visit http://example.com today</p>;\n"],
    ["jsx slashes", "b.tsx", "const a = <p>one // two</p>;\n"],
    [
      "jsx apostrophe",
      "c.tsx",
      "const a = <p>Don't</p>;\nconst u = 'http://x.com';\n",
    ],
    [
      "jsx backtick",
      "c2.tsx",
      "const a = <p>Use ` here</p>;\nconst u = 'a // b';\nconst v = 2;\n",
    ],
    [
      "nested template",
      "d.ts",
      "const h = `\n  ${items.map((i) => `\n    <b>${i}</b>\n  `)}\n  see // here\n`;\n",
    ],
    [
      "template url css",
      "d2.ts",
      "const h = `\n  ${a ? `x` : `y`}\n  // keep\n`;\n",
    ],
    ["template brace str", "d3.ts", 'const h = `${f("}")} // keep`;\n'],
    ["template w/ comment in expr", "d4.ts", "const h = `${a} \\` // keep`;\n"],
    ["regex class", "e.ts", "const r = /[/]\\/\\/x/.test(a);\n"],
    ["regex after paren", "e2.ts", "if (x) /\\/\\/ab/.test(y);\n"],
    ["js string continuation", "e3.js", "const s = 'a \\\n // keep';\n"],
    [
      "php heredoc",
      "f.php",
      "<?php\n$a = <<<EOT\nhttp://x.com // keep\n/* keep */\nEOT;\n",
    ],
    ["php html", "f2.php", "<p>see // this</p>\n<?php echo 1;\n"],
    [
      "java text block",
      "G.java",
      'String a = """\n  // keep\n  http://x.com\n  """;\n',
    ],
    [
      "cs verbatim",
      "h.cs",
      'var a = @"C:\\dir\\"; var b = "// keep";\nvar c = @"\n// keep\n";\n',
    ],
    ["cs raw", "h2.cs", 'var a = """\n  // keep\n  """;\n'],
    ["cpp raw", "i.cpp", 'auto s = R"(\n// keep\n)";\n'],
    ["rust raw", "j.rs", 'let s = r#"\n// keep\n"#;\n'],
    ["rust multi", "j2.rs", 'let s = "a\n // keep\n";\n'],
    ["go raw", "k.go", 's := `${`\nt := "// keep"\nu := `\n// keep\n`\n'],
    ["sh heredoc", "l.sh", "cat <<EOF\n# keep\nEOF\n"],
    ["sh multi string", "l2.sh", 'echo "a\n# keep\n"\n'],
    ["sh single multi", "l3.sh", "awk '\n# keep\n{ print }'\n"],
    ["ruby heredoc", "m.rb", "x = <<~TXT\n  # keep\nTXT\n"],
    ["ruby interp", "m2.rb", 'x = "a #{b} # keep"\ny = %q(a # keep)\n'],
    ["perl", "n.pl", "$x =~ s/a # b/c/;\n"],
    ["elixir doc", "o.ex", '@doc """\n# Heading\n"""\n'],
    ["yaml block", "p.yml", "a: |\n  # keep\n  text\nb: 1\n"],
    ["yaml plain", "p2.yml", "a: it's\nb: 'x # keep'\n"],
    ["toml multi", "q.toml", 'a = """\n# keep\n"""\n'],
    ["sql multi", "r.sql", "insert into a values ('x\n-- keep\n');\n"],
    ["sql backslash", "r2.sql", "select 'C:\\', '-- keep';\n"],
    ["lua long", "s.lua", "a = [[\n-- keep\n]]\n"],
    ["haskell op", "t.hs", "a --> b = c\n"],
    ["ocaml mult", "u.ml", "let f = ( *) 1 2\n"],
    ["fsharp op", "v.fs", "let f = (*) 1 2\nlet b = 3\n"],
    ["fsharp triple", "v2.fs", 'let a = """\n// keep\n"""\n'],
    ["ps here", "w.ps1", '$a = @"\n# keep\n"@\n'],
    ["lisp multi", "x.el", '(setq a "x\n; keep\n")\n'],
    ["lisp char", "x2.clj", "(def a \\;)\n(def b 1)\n"],
    ["makefile", "Makefile", 'a:\n\techo "\\#x # keep"\n'],
    ["cmake bracket", "y.cmake", "set(a [[\n# keep\n]])\n"],
    ["dockerfile heredoc", "Dockerfile", "RUN <<EOF\n# keep\necho\nEOF\n"],
    ["html script", "z.html", '<script>var a = "<!-- keep -->";</script>\n'],
    [
      "html text apostrophe",
      "z2.html",
      "<p>it's</p><textarea><!-- keep --></textarea>\n",
    ],
    ["css data", "a.css", "a{background:url(data:x/*keep*/y)}\n"],
    ["scss url", "a.scss", "a{background:url( //cdn.x/y.png)}\n"],
    ["python multi", "a.py", "a = '''\n# keep\n'''\nb = 'x\\\n# keep'\n"],
    ["python nested", "b.py", 'a = """it\'s\n# keep\n"""\n'],
    ["R raw", "a.r", 'a <- r"(\n# keep\n)"\n'],
    ["erlang char", "a.erl", "A = $%, B = 1.\n"],
    [
      "swift ml",
      "a.swift",
      'let a = """\n// keep\n"""\nlet r = #"a" // keep"#\n',
    ],
    ["bat", "a.bat", "echo a :: keep\n"],
    ["ini hash", "a.ini", "color = #fff\npass = a #keep\n"],
    ["graphql/unknown", "a.graphql", "# keep\n"],
    ["kotlin tmpl", "a.kt", 'val a = """\n// ${"x"} keep\n"""\n'],
    ["ruby regex", "n.rb", "x = /\n  #{y}\n/x\n"],
    ["ruby open regex", "n2.rb", "x = /^ # keep\n  ruby # keep\n/x.match(y)\n"],
    [
      "go cgo block",
      "c1.go",
      'package a\n\n/*\n#include <stdio.h>\n*/\nimport "C"\n',
    ],
    [
      "go cgo lines",
      "c2.go",
      'package a\n\n// #cgo LDFLAGS: -lm\nimport "C"\n\n//export Foo\nfunc Foo() {}\n',
    ],
    [
      "go cgo group",
      "c3.go",
      'package a\n\nimport (\n\t"fmt"\n\t// #include <a.h>\n\t"C"\n)\n',
    ],
    ["yaml escaped quote", "q1.yml", 'a: "say \\"hi\n  # keep"\nb: 1\n'],
    ["yaml quoted hash", "q2.yml", 'a: "x # keep\n  # keep"\nb: 1\n'],
  ])("never changes code: %s", (_, name, source) => {
    expect(strip(name, source).output).toBe(source);
  });

  it.each([
    [
      "a1.ts",
      'const a = 1; // x\n/* b */\nconst u = "http://a";\n',
      'const a = 1;\nconst u = "http://a";\n',
    ],
    [
      "a2.tsx",
      "// x\nconst a = <p>{/* c */}hi</p>; // y\n",
      "const a = <p>{}hi</p>;\n",
    ],
    ["a3.py", "# x\na = 1 # y\n", "a = 1\n"],
    ["a4.sh", "#!/bin/sh\n# x\necho 1 # y\n", "#!/bin/sh\necho 1\n"],
    ["a5.yml", "# x\na: 1 # y\n", "a: 1\n"],
    [
      "a5b.yml",
      "# x\na: \"b\\n\" # don't\nc: it's 'd'\n",
      "a: \"b\\n\" # don't\nc: it's 'd'\n",
    ],
    ["a8b.go", 's := "C" // x\n', 's := "C"\n'],
    ["A6.java", "/** d */\nint a; // x\n", "int a;\n"],
    ["a7.rs", "let a = 1; // x\n", "let a = 1;\n"],
    ["a8.go", "a := 1 // x\n", "a := 1\n"],
    ["a9.sql", "select 1 -- x\n", "select 1\n"],
    ["a10.php", "<?php\n$a = 1; // x\n", "<?php\n$a = 1;\n"],
    ["a11.ex", "# x\na = 1\n", "a = 1\n"],
    ["a12.rb", "a = 1 # x\n", "a = 1\n"],
    ["n.rs", "/* a /* b */ c */ let a = 1;\n", " let a = 1;\n"],
    ["w.ts", "return/* x */1;\n", "return 1;\n"],
    ["h.rb", "a = <<~X\n  # keep\nX\n# x\n", "a = <<~X\n  # keep\nX\n"],
    [
      "j.tsx",
      "const a = <p>Don't // keep</p>; // x\n",
      "const a = <p>Don't // keep</p>;\n",
    ],
    ["s.sh", 'a="$(echo "b # keep")" # x\n', 'a="$(echo "b # keep")"\n'],
  ])("removes comments from %s: %j", (name, source, expected) => {
    expect(strip(name, source).output).toBe(expected);
  });

  it("reports files it cannot read safely", () => {
    const source = 'const a = "unterminated;\n// comment\n';
    const { output, result } = strip("broken.ts", source);
    expect(output).toBe(source);
    expect(result.skipped).toBe("ambiguous-syntax");
  });
});
