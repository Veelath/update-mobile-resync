import { expect, test } from '@jest/globals';
import { parseTemplateOutline, type OutlineLine } from '../src/services/templateRead';

// The website's parseTemplateOutline (src/lib/templateOutline.ts, 27361a0) was run on these same lines, and its chapters are the
// expected result here. A change to either parser must keep these equal (both read the same typed or bold outline the same way).
const CASES: { name: string; lines: (string | OutlineLine)[]; expected: unknown }[] = [
  {
    name: "typed contents page with tabs and page numbers",
    lines: ["Chapter 1", "Introduction\t1", "Background of the Study\t2", "Statement of the Problem\t4", "Chapter 2", "Review of Related Literature\t6", "Methodology\t12", "Chapter 3", "Results and Discussion\t20", "Conclusion\t30", "References\t34"],
    expected: [
      {
        "id": "c1",
        "title": "Chapter 1",
        "sections": [
          "Introduction",
          "Background of the Study",
          "Statement of the Problem"
        ]
      },
      {
        "id": "c2",
        "title": "Chapter 2",
        "sections": [
          "Review of Related Literature",
          "Methodology"
        ]
      },
      {
        "id": "c3",
        "title": "Chapter 3",
        "sections": [
          "Results and Discussion",
          "Conclusion",
          "References"
        ]
      }
    ],
  },
  {
    name: "numbered outline with bold chapter lines",
    lines: [{"text": "CHAPTER I INTRODUCTION", "bold": true}, "Background of the study. The rise of online shopping changed campus trade.", "1.1 Objectives of the Study", "1.2 Scope and Limitations", {"text": "CHAPTER II METHODOLOGY", "bold": true}, "2.1 Research Design", "2.2 Respondents", "CHAPTER III RESULTS", "Summary", "Findings"],
    expected: [
      {
        "id": "c1",
        "title": "CHAPTER I INTRODUCTION",
        "sections": [
          "1.1 Objectives of the Study",
          "1.2 Scope and Limitations"
        ]
      },
      {
        "id": "c2",
        "title": "CHAPTER II METHODOLOGY",
        "sections": [
          "2.1 Research Design",
          "2.2 Respondents"
        ]
      },
      {
        "id": "c3",
        "title": "CHAPTER III RESULTS",
        "sections": [
          "Summary",
          "Findings"
        ]
      }
    ],
  },
  {
    name: "title page and approval sheet ignored",
    lines: ["Approval Sheet", "Acknowledgements", "Table of Contents", "Introduction ....... 1", "Methodology ....... 9", "Results ....... 15", "Appendices", "Appendix A ....... 40", "Curriculum Vitae"],
    expected: [
      {
        "id": "c1",
        "title": "Template headings",
        "sections": [
          "Introduction",
          "Methodology",
          "Results"
        ]
      }
    ],
  },
  {
    name: "plain headings with a sentence in between",
    lines: ["Introduction", "The study explores how students resell items on campus and why they trust one another.", "Related Literature", "Methodology", "Results", "Conclusion"],
    expected: [
      {
        "id": "c1",
        "title": "Template headings",
        "sections": [
          "Introduction",
          "Related Literature",
          "Methodology",
          "Results",
          "Conclusion"
        ]
      }
    ],
  },
];

CASES.forEach(({ name, lines, expected }) => {
  test(`reads the same headings as the website: ${name}`, () => {
    expect(parseTemplateOutline(lines)).toEqual(expected);
  });
});
