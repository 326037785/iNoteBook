# Phase 9 · Mixed Markdown and HTML

## Goal

Read repository documentation with embedded HTML, tables of contents and illustrations in Markdown preview.

## Implementation

Parse and sanitize embedded markup before math and syntax highlighting. Resolve named anchors and generated heading IDs within the active preview. Keep fenced examples literal. Use local copies of GitHub images when the repository directory matches and retain image dimensions and alignment.

## Verification

- The PointCloud README rendered 332 bold elements and 49 line breaks. The 3D Models link reached its target. The Princeton image loaded offline at 50% width.
- Enhanced, GitHub and CommonMark modes rendered mixed markup. The source file remained byte-for-byte identical.
- Layout checks exercise mixed markup, code, math, unsafe tags and anchor navigation.

## Pending

Remote image availability depends on network access and upstream hosting.
