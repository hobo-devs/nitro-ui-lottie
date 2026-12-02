# Architecture Decision Records

This folder records the important decisions of the nitro-ui-lottie port. Each record is short. It
tells what we decided, why, and what follows from it.

## Index

| No.  | Title                                                                  | Status   |
| ---- | ---------------------------------------------------------------------- | -------- |
| 0001 | [Port from lottie-react-native v8](0001-port-from-lottie-react-native-v8.md) | Accepted |
| 0002 | [Support iOS and Android only](0002-ios-and-android-only.md)           | Accepted |
| 0003 | [Drop React Native-only pieces](0003-drop-react-native-only-pieces.md) | Accepted |
| 0004 | [Module and type names](0004-module-and-type-names.md)                 | Accepted |
| 0005 | [Native Lottie dependencies](0005-native-lottie-dependencies.md)       | Accepted |
| 0006 | [No thread hops](0006-no-thread-hops.md)                               | Accepted |
| 0007 | [Store props, apply in afterUpdate](0007-store-props-apply-in-after-update.md) | Accepted |
| 0008 | [Source handling](0008-source-handling.md)                             | Accepted |
| 0009 | [Repository layout](0009-repository-layout.md)                         | Accepted |
| 0010 | [Generated Nitro bindings are not committed](0010-generated-bindings-not-committed.md) | Accepted |
| 0011 | [Publishing](0011-publishing.md)                                       | Accepted, release steps superseded by 0020 |
| 0012 | [No intrinsic size](0012-no-intrinsic-size.md)                         | Accepted |
| 0013 | [Fix `duration`](0013-fix-duration.md)                                 | Accepted |
| 0014 | [Callback timing](0014-callback-timing.md)                             | Accepted |
| 0015 | [Playback, window and cell reuse](0015-playback-window-and-reuse.md)   | Accepted |
| 0016 | [Android Lottie view](0016-android-lottie-view.md)                     | Accepted |
| 0017 | [iOS Lottie view](0017-ios-lottie-view.md)                             | Accepted |
| 0018 | [Debug counters](0018-debug-counters.md)                               | Accepted |
| 0019 | [Performance test methodology](0019-performance-test-methodology.md)   | Accepted |
| 0020 | [Automated releases with release-please](0020-release-please.md)      | Accepted |

## Add a record

1. Copy the template below into `NNNN-short-title.md`. Use the next free number.
2. Keep it short and concrete. Name the files and symbols that the decision affects.
3. Add a row to the index.
4. Do not rewrite an accepted record. To change a decision, write a new record and set the old
   one to "Superseded by NNNN".

## Template

```md
# NNNN. Title

## Status

Proposed | Accepted | Superseded by NNNN

## Context

The problem and the facts that force a decision.

## Decision

What we do.

## Consequences

What becomes easier or harder. What we must do because of this decision.
```
