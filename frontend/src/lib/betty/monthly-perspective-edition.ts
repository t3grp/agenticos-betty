export interface MonthlyPerspectiveText {
  key: string;
  spanClassName?: string;
}

export interface MonthlyPerspectiveNode {
  tag: string;
  className?: string;
  id?: string;
  href?: string;
  style?: string;
  role?: string;
  scope?: string;
  "aria-hidden"?: string;
  "aria-labelledby"?: string;
  ariaLabelKey?: string;
  children?: (MonthlyPerspectiveNode | MonthlyPerspectiveText)[];
}

export const MONTHLY_PERSPECTIVE_EDITION: MonthlyPerspectiveNode = {
  tag: "body",
  children: [
    {
      tag: "header",
      className: "mast",
      children: [
        {
          tag: "div",
          className: "wrap",
          children: [
            {
              tag: "div",
              className: "wordmark",
              ariaLabelKey: "betty.monthlyPerspective.mast.wrap.wordmarkLabel",
              children: [{ key: "betty.monthlyPerspective.mast.wrap.wordmark" }],
            },
            {
              tag: "div",
              className: "issue",
              children: [{ key: "betty.monthlyPerspective.mast.wrap.issue" }],
            },
          ],
        },
      ],
    },
    {
      tag: "div",
      className: "hero",
      children: [
        {
          tag: "div",
          className: "chev",
          "aria-hidden": "true",
          children: [{ key: "betty.monthlyPerspective.hero.chev" }],
        },
        {
          tag: "div",
          className: "wrap",
          children: [
            {
              tag: "p",
              className: "kicker",
              children: [{ key: "betty.monthlyPerspective.hero.wrap.kicker" }],
            },
            { tag: "h1", children: [{ key: "betty.monthlyPerspective.hero.wrap.h1" }] },
            {
              tag: "p",
              className: "dek",
              children: [{ key: "betty.monthlyPerspective.hero.wrap.dek" }],
            },
            {
              tag: "nav",
              className: "for",
              ariaLabelKey: "betty.monthlyPerspective.hero.wrap.forLabel",
              children: [
                {
                  tag: "a",
                  href: "#view",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a1" }],
                },
                {
                  tag: "a",
                  href: "#presence",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a2" }],
                },
                {
                  tag: "a",
                  href: "#market",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a3" }],
                },
                {
                  tag: "a",
                  href: "#rivals",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a4" }],
                },
                {
                  tag: "a",
                  href: "#implications",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a5" }],
                },
                {
                  tag: "a",
                  href: "#recs",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a6" }],
                },
                {
                  tag: "a",
                  href: "#next",
                  children: [{ key: "betty.monthlyPerspective.hero.wrap.for.a7" }],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      tag: "div",
      className: "wrap",
      children: [
        {
          tag: "div",
          className: "stats",
          role: "list",
          children: [
            {
              tag: "div",
              className: "stat",
              role: "listitem",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.stats.stat1.b" }] },
                {
                  tag: "small",
                  children: [{ key: "betty.monthlyPerspective.wrap.stats.stat1.small" }],
                },
              ],
            },
            {
              tag: "div",
              className: "stat",
              role: "listitem",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.stats.stat2.b" }] },
                {
                  tag: "small",
                  children: [{ key: "betty.monthlyPerspective.wrap.stats.stat2.small" }],
                },
              ],
            },
            {
              tag: "div",
              className: "stat",
              role: "listitem",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.stats.stat3.b" }] },
                {
                  tag: "small",
                  children: [{ key: "betty.monthlyPerspective.wrap.stats.stat3.small" }],
                },
              ],
            },
            {
              tag: "div",
              className: "stat",
              role: "listitem",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.stats.stat4.b" }] },
                {
                  tag: "small",
                  children: [{ key: "betty.monthlyPerspective.wrap.stats.stat4.small" }],
                },
              ],
            },
            {
              tag: "div",
              className: "stat",
              role: "listitem",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.stats.stat5.b" }] },
                {
                  tag: "small",
                  children: [{ key: "betty.monthlyPerspective.wrap.stats.stat5.small" }],
                },
              ],
            },
          ],
        },
        {
          tag: "p",
          className: "src-note",
          children: [{ key: "betty.monthlyPerspective.wrap.srcNote" }],
        },
        {
          tag: "section",
          id: "view",
          "aria-labelledby": "sview",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section1.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "sview",
                  children: [{ key: "betty.monthlyPerspective.wrap.section1.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section1.lede" }],
            },
            {
              tag: "div",
              className: "shifts",
              children: [
                {
                  tag: "article",
                  className: "sf",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf1.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf1.h3" }],
                    },
                    {
                      tag: "p",
                      className: "now",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf1.now" }],
                    },
                    {
                      tag: "p",
                      className: "then",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf1.then" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "sf",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf2.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf2.h3" }],
                    },
                    {
                      tag: "p",
                      className: "now",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf2.now" }],
                    },
                    {
                      tag: "p",
                      className: "then",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf2.then" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "sf",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf3.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf3.h3" }],
                    },
                    {
                      tag: "p",
                      className: "now",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf3.now" }],
                    },
                    {
                      tag: "p",
                      className: "then",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf3.then" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "sf",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf4.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf4.h3" }],
                    },
                    {
                      tag: "p",
                      className: "now",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf4.now" }],
                    },
                    {
                      tag: "p",
                      className: "then",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf4.then" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "sf",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf5.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf5.h3" }],
                    },
                    {
                      tag: "p",
                      className: "now",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf5.now" }],
                    },
                    {
                      tag: "p",
                      className: "then",
                      children: [{ key: "betty.monthlyPerspective.wrap.section1.shifts.sf5.then" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "div",
          className: "quote",
          children: [
            {
              tag: "blockquote",
              children: [{ key: "betty.monthlyPerspective.wrap.quote.blockquote" }],
            },
            { tag: "cite", children: [{ key: "betty.monthlyPerspective.wrap.quote.cite" }] },
          ],
        },
        {
          tag: "section",
          id: "presence",
          "aria-labelledby": "spres",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section2.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "spres",
                  children: [{ key: "betty.monthlyPerspective.wrap.section2.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section2.lede" }],
            },
            {
              tag: "div",
              className: "legend",
              ariaLabelKey: "betty.monthlyPerspective.wrap.section2.legendLabel",
              children: [
                {
                  tag: "span",
                  children: [
                    {
                      key: "betty.monthlyPerspective.wrap.section2.legend.span1",
                      spanClassName: "pill building",
                    },
                  ],
                },
                {
                  tag: "span",
                  children: [
                    {
                      key: "betty.monthlyPerspective.wrap.section2.legend.span2",
                      spanClassName: "pill gap",
                    },
                  ],
                },
              ],
            },
            {
              tag: "div",
              className: "qgrid",
              children: [
                {
                  tag: "article",
                  className: "q",
                  children: [
                    {
                      tag: "div",
                      className: "qhead q1",
                      children: [
                        {
                          tag: "span",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qhead.span" },
                          ],
                        },
                        {
                          tag: "h3",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qhead.h3" },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "div",
                      className: "qbody",
                      children: [
                        {
                          tag: "dl",
                          children: [
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qbody.dl.dt1",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qbody.dl.dd1",
                                },
                              ],
                            },
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qbody.dl.dt2",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qbody.dl.dd2",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "qfoot",
                          children: [
                            {
                              tag: "span",
                              className: "pill building",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q1.qbody.qfoot.pill",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "q",
                  children: [
                    {
                      tag: "div",
                      className: "qhead q2",
                      children: [
                        {
                          tag: "span",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qhead.span" },
                          ],
                        },
                        {
                          tag: "h3",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qhead.h3" },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "div",
                      className: "qbody",
                      children: [
                        {
                          tag: "dl",
                          children: [
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qbody.dl.dt1",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qbody.dl.dd1",
                                },
                              ],
                            },
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qbody.dl.dt2",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qbody.dl.dd2",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "qfoot",
                          children: [
                            {
                              tag: "span",
                              className: "pill building",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q2.qbody.qfoot.pill",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "q",
                  children: [
                    {
                      tag: "div",
                      className: "qhead q3",
                      children: [
                        {
                          tag: "span",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qhead.span" },
                          ],
                        },
                        {
                          tag: "h3",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qhead.h3" },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "div",
                      className: "qbody",
                      children: [
                        {
                          tag: "dl",
                          children: [
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qbody.dl.dt1",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qbody.dl.dd1",
                                },
                              ],
                            },
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qbody.dl.dt2",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qbody.dl.dd2",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "qfoot",
                          children: [
                            {
                              tag: "span",
                              className: "pill gap",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q3.qbody.qfoot.pill",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "q",
                  children: [
                    {
                      tag: "div",
                      className: "qhead q4",
                      children: [
                        {
                          tag: "span",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qhead.span" },
                          ],
                        },
                        {
                          tag: "h3",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qhead.h3" },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "div",
                      className: "qbody",
                      children: [
                        {
                          tag: "dl",
                          children: [
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qbody.dl.dt1",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qbody.dl.dd1",
                                },
                              ],
                            },
                            {
                              tag: "dt",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qbody.dl.dt2",
                                },
                              ],
                            },
                            {
                              tag: "dd",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qbody.dl.dd2",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "qfoot",
                          children: [
                            {
                              tag: "span",
                              className: "pill gap",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section2.qgrid.q4.qbody.qfoot.pill",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "section",
          "aria-labelledby": "smap",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section3.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "smap",
                  children: [{ key: "betty.monthlyPerspective.wrap.section3.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section3.lede" }],
            },
            {
              tag: "div",
              className: "scroll",
              children: [
                {
                  tag: "table",
                  className: "tbl",
                  children: [
                    {
                      tag: "thead",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.thead.tr.th1",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.thead.tr.th2",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.thead.tr.th3",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.thead.tr.th4",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "tbody",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr1.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr1.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr1.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr1.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr2.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr2.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr2.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr2.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr3.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr3.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr3.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr3.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr4.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr4.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr4.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr4.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr5.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr5.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr5.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr5.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr6.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr6.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr6.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr6.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr7.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr7.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr7.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr7.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr8.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr8.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr8.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr8.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr9.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr9.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr9.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr9.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr10.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr10.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  tag: "span",
                                  className: "dots",
                                  ariaLabelKey:
                                    "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr10.td3.dotsLabel",
                                  children: [
                                    { tag: "i", className: "on" },
                                    { tag: "i", className: "on" },
                                    { tag: "i" },
                                    { tag: "i" },
                                  ],
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section3.scroll.tbl.tbody.tr10.move",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "p",
              className: "note",
              children: [{ key: "betty.monthlyPerspective.wrap.section3.note" }],
            },
          ],
        },
        {
          tag: "section",
          id: "market",
          "aria-labelledby": "smkt",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section4.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "smkt",
                  children: [{ key: "betty.monthlyPerspective.wrap.section4.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section4.lede" }],
            },
            {
              tag: "div",
              className: "mstats",
              role: "list",
              children: [
                {
                  tag: "div",
                  role: "listitem",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.mstats.div1.b" }],
                    },
                    {
                      tag: "small",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.mstats.div1.small" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  role: "listitem",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.mstats.div2.b" }],
                    },
                    {
                      tag: "small",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.mstats.div2.small" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  role: "listitem",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.mstats.div3.b" }],
                    },
                    {
                      tag: "small",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.mstats.div3.small" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  role: "listitem",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.mstats.div4.b" }],
                    },
                    {
                      tag: "small",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.mstats.div4.small" },
                      ],
                    },
                  ],
                },
              ],
            },
            { tag: "h3", children: [{ key: "betty.monthlyPerspective.wrap.section4.h31" }] },
            {
              tag: "p",
              style: "font-size:15px;color:#333",
              children: [{ key: "betty.monthlyPerspective.wrap.section4.p" }],
            },
            {
              tag: "div",
              className: "missions",
              children: [
                {
                  tag: "div",
                  className: "mi",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi1.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi1.p" }],
                    },
                    {
                      tag: "p",
                      className: "map",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.missions.mi1.map" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "mi",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi2.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi2.p" }],
                    },
                    {
                      tag: "p",
                      className: "map",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.missions.mi2.map" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "mi",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi3.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi3.p" }],
                    },
                    {
                      tag: "p",
                      className: "map",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.missions.mi3.map" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "mi",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi4.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.missions.mi4.p" }],
                    },
                    {
                      tag: "p",
                      className: "map",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section4.missions.mi4.map" },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "p",
              className: "note",
              style: "margin-top:-14px",
              children: [{ key: "betty.monthlyPerspective.wrap.section4.note" }],
            },
            {
              tag: "h3",
              style: "margin-top:30px",
              children: [{ key: "betty.monthlyPerspective.wrap.section4.h32" }],
            },
            {
              tag: "div",
              className: "scroll",
              children: [
                {
                  tag: "table",
                  className: "tbl",
                  children: [
                    {
                      tag: "thead",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.thead.tr.th1",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.thead.tr.th2",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.thead.tr.th3",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "tbody",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr1.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr1.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr1.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr2.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr2.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr2.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr3.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr3.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr3.move",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr4.td1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr4.td2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "move",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section4.scroll.tbl.tbody.tr4.move",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "div",
              className: "alert",
              children: [
                { tag: "b", children: [{ key: "betty.monthlyPerspective.wrap.section4.alert.b" }] },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.alert.div.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.alert.div.p" }],
                    },
                  ],
                },
              ],
            },
            { tag: "h3", children: [{ key: "betty.monthlyPerspective.wrap.section4.h33" }] },
            {
              tag: "div",
              className: "visa",
              children: [
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.visa.div1.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.visa.div1.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.visa.div2.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section4.visa.div2.p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "section",
          id: "rivals",
          "aria-labelledby": "sriv",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section5.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "sriv",
                  children: [{ key: "betty.monthlyPerspective.wrap.section5.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section5.lede" }],
            },
            {
              tag: "span",
              className: "lic",
              children: [{ key: "betty.monthlyPerspective.wrap.section5.lic" }],
            },
            { tag: "h3", children: [{ key: "betty.monthlyPerspective.wrap.section5.h31" }] },
            {
              tag: "div",
              className: "scroll",
              children: [
                {
                  tag: "table",
                  className: "hm",
                  children: [
                    {
                      tag: "thead",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th1",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th2",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th3",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th4",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th5",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th6",
                                },
                              ],
                            },
                            {
                              tag: "th",
                              scope: "col",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.thead.tr.th7",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "tbody",
                      children: [
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h3",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.h31",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h3",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.h32",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.h41",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.h42",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.h0",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr1.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.h41",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.h42",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.h01",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.h02",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.h1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr2.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.h21",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.h22",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.h23",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.h24",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.h1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr3.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          className: "acn",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.h11",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h3",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.h3",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.h2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.h0",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.h12",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.acn.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.h4",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.h01",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.h02",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.h03",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.h04",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr4.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h3",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.h3",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.h1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.h01",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.h02",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.h03",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr5.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.h2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.h11",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.h12",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.h0",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.h13",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr6.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h3",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.h3",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h1",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.h1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h2",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.h2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.h01",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "h0",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.h02",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr7.tot",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "tr",
                          children: [
                            {
                              tag: "td",
                              className: "f",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.f",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot1",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot2",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot3",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot4",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot5",
                                },
                              ],
                            },
                            {
                              tag: "td",
                              className: "tot",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.scroll.hm.tbody.tr8.tot6",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "p",
              className: "note",
              children: [{ key: "betty.monthlyPerspective.wrap.section5.note" }],
            },
            {
              tag: "div",
              className: "cmp-grid",
              children: [
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.h3" }],
                    },
                    {
                      tag: "div",
                      className: "moves",
                      style: "grid-template-columns:1fr;margin-top:6px",
                      children: [
                        {
                          tag: "div",
                          className: "mv",
                          children: [
                            {
                              tag: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv1.h4",
                                },
                              ],
                            },
                            {
                              tag: "ul",
                              children: [
                                {
                                  tag: "li",
                                  children: [
                                    {
                                      key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv1.ul.li1",
                                    },
                                  ],
                                },
                                {
                                  tag: "li",
                                  children: [
                                    {
                                      key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv1.ul.li2",
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "mv",
                          children: [
                            {
                              tag: "h4",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv2.h4",
                                },
                              ],
                            },
                            {
                              tag: "ul",
                              children: [
                                {
                                  tag: "li",
                                  children: [
                                    {
                                      key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv2.ul.li1",
                                    },
                                  ],
                                },
                                {
                                  tag: "li",
                                  children: [
                                    {
                                      key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div1.moves.mv2.ul.li2",
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.h3" }],
                    },
                    {
                      tag: "div",
                      className: "eco-bars",
                      role: "img",
                      ariaLabelKey:
                        "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBarsLabel",
                      children: [
                        {
                          tag: "div",
                          className: "row",
                          children: [
                            {
                              tag: "span",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row1.span",
                                },
                              ],
                            },
                            {
                              tag: "div",
                              className: "trk",
                              children: [{ tag: "div", className: "acn", style: "width:17.7%" }],
                            },
                            {
                              tag: "span",
                              className: "lead",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row1.lead",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "row",
                          children: [
                            {
                              tag: "span",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row2.span",
                                },
                              ],
                            },
                            {
                              tag: "div",
                              className: "trk",
                              children: [{ tag: "div", className: "acn", style: "width:14.6%" }],
                            },
                            {
                              tag: "span",
                              className: "lead",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row2.lead",
                                },
                              ],
                            },
                          ],
                        },
                        {
                          tag: "div",
                          className: "row",
                          children: [
                            {
                              tag: "span",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row3.span",
                                },
                              ],
                            },
                            {
                              tag: "div",
                              className: "trk",
                              children: [{ tag: "div", className: "acn", style: "width:4.6%" }],
                            },
                            {
                              tag: "span",
                              className: "lead",
                              children: [
                                {
                                  key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.ecoBars.row3.lead",
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      tag: "p",
                      className: "note",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section5.cmpGrid.div2.note" },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "h3",
              style: "margin-top:30px",
              children: [{ key: "betty.monthlyPerspective.wrap.section5.h32" }],
            },
            {
              tag: "div",
              className: "moves",
              children: [
                {
                  tag: "div",
                  className: "mv",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.moves.mv1.h4" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv1.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv1.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv1.ul.li3" },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "mv",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.moves.mv2.h4" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv2.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv2.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv2.ul.li3" },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "mv",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.moves.mv3.h4" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv3.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv3.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section5.moves.mv3.ul.li3" },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "div",
              className: "rfp",
              children: [
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.rfp.div1.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.rfp.div1.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "h4",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.rfp.div2.h4" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section5.rfp.div2.p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "section",
          id: "implications",
          "aria-labelledby": "simp",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section6.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "simp",
                  children: [{ key: "betty.monthlyPerspective.wrap.section6.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section6.lede" }],
            },
            {
              tag: "div",
              className: "imps",
              children: [
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im1.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im1.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im1.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im2.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im2.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im2.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im3.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im3.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im3.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im4.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im4.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im4.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im5.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im5.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im5.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im6.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im6.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im6.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im7.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im7.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im7.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im8.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im8.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im8.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "im",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im9.b" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im9.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section6.imps.im9.p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "section",
          id: "recs",
          "aria-labelledby": "srec",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section7.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "srec",
                  children: [{ key: "betty.monthlyPerspective.wrap.section7.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section7.lede" }],
            },
            {
              tag: "div",
              className: "recs",
              children: [
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc1.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc1.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc1.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc1.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc2.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc2.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc2.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc2.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc3.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc3.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc3.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc3.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc4.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc4.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc4.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc4.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc5.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc5.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc5.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc5.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc6.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc6.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc6.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc6.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc7.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc7.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc7.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc7.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc8.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc8.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc8.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc8.ok" }],
                    },
                  ],
                },
                {
                  tag: "article",
                  className: "rc",
                  children: [
                    {
                      tag: "span",
                      className: "lvtag",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc9.lvtag" }],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc9.h3" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc9.p" }],
                    },
                    {
                      tag: "p",
                      className: "ok",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.recs.rc9.ok" }],
                    },
                  ],
                },
              ],
            },
            {
              tag: "div",
              className: "bbbr-strip",
              ariaLabelKey: "betty.monthlyPerspective.wrap.section7.bbbrStripLabel",
              children: [
                {
                  tag: "div",
                  className: "b1",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b1.b" }],
                    },
                    {
                      tag: "span",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b1.span" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "b2",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b2.b" }],
                    },
                    {
                      tag: "span",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b2.span" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "b3",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b3.b" }],
                    },
                    {
                      tag: "span",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b3.span" },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "b4",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b4.b" }],
                    },
                    {
                      tag: "span",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section7.bbbrStrip.b4.span" },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          tag: "section",
          id: "next",
          "aria-labelledby": "snext2",
          children: [
            {
              tag: "div",
              className: "sh",
              children: [
                {
                  tag: "span",
                  className: "gt",
                  "aria-hidden": "true",
                  children: [{ key: "betty.monthlyPerspective.wrap.section8.sh.gt" }],
                },
                {
                  tag: "h2",
                  id: "snext2",
                  children: [{ key: "betty.monthlyPerspective.wrap.section8.sh.h2" }],
                },
              ],
            },
            {
              tag: "p",
              className: "lede",
              children: [{ key: "betty.monthlyPerspective.wrap.section8.lede" }],
            },
            {
              tag: "div",
              className: "horizons",
              children: [
                {
                  tag: "div",
                  className: "hz hz1",
                  children: [
                    {
                      tag: "p",
                      className: "when",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.when" },
                      ],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.h3" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.ul.li3" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.ul.li4" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz1.ul.li5" },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "hz hz2",
                  children: [
                    {
                      tag: "p",
                      className: "when",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.when" },
                      ],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.h3" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.ul.li3" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.ul.li4" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz2.ul.li5" },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  tag: "div",
                  className: "hz hz3",
                  children: [
                    {
                      tag: "p",
                      className: "when",
                      children: [
                        { key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.when" },
                      ],
                    },
                    {
                      tag: "h3",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.h3" }],
                    },
                    {
                      tag: "ul",
                      children: [
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.ul.li1" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.ul.li2" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.ul.li3" },
                          ],
                        },
                        {
                          tag: "li",
                          children: [
                            { key: "betty.monthlyPerspective.wrap.section8.horizons.hz3.ul.li4" },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              tag: "h3",
              style: "margin-top:28px",
              children: [{ key: "betty.monthlyPerspective.wrap.section8.h3" }],
            },
            {
              tag: "div",
              className: "signals",
              children: [
                {
                  tag: "div",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div1.b" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div1.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div2.b" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div2.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div3.b" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div3.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div4.b" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div4.p" }],
                    },
                  ],
                },
                {
                  tag: "div",
                  children: [
                    {
                      tag: "b",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div5.b" }],
                    },
                    {
                      tag: "p",
                      children: [{ key: "betty.monthlyPerspective.wrap.section8.signals.div5.p" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      tag: "footer",
      children: [
        {
          tag: "div",
          className: "wrap",
          children: [
            { tag: "h3", children: [{ key: "betty.monthlyPerspective.footer.wrap.h3" }] },
            { tag: "p", children: [{ key: "betty.monthlyPerspective.footer.wrap.p1" }] },
            { tag: "p", children: [{ key: "betty.monthlyPerspective.footer.wrap.p2" }] },
            {
              tag: "div",
              className: "sign",
              children: [
                {
                  tag: "div",
                  className: "wordmark",
                  ariaLabelKey: "betty.monthlyPerspective.footer.wrap.sign.wordmarkLabel",
                  children: [{ key: "betty.monthlyPerspective.footer.wrap.sign.wordmark" }],
                },
                {
                  tag: "div",
                  className: "ltbc",
                  children: [{ key: "betty.monthlyPerspective.footer.wrap.sign.ltbc" }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};
