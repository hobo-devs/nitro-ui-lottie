# Changelog

## [0.1.1](https://github.com/hobo-devs/nitro-ui-lottie/compare/v0.1.0...v0.1.1) (2026-12-02)


### Performance Improvements

* **ios:** pause hidden list cells; iPhone 12 Pro release run ([#5](https://github.com/hobo-devs/nitro-ui-lottie/issues/5)) ([53a8f8b](https://github.com/hobo-devs/nitro-ui-lottie/commit/53a8f8b21c7676558c769df569cc9dcaa3ee1a1c))

## [0.1.0](https://github.com/hobo-devs/nitro-ui-lottie/compare/v0.0.1...v0.1.0) (2026-12-02)


### Features

* **android:** implement the phase 2 Lottie view contract ([53df8e2](https://github.com/hobo-devs/nitro-ui-lottie/commit/53df8e2d13c23e58a548d9527eeaca313c01a625))
* **android:** reload on a recyclingKey change, skip unchanged sources ([091ac01](https://github.com/hobo-devs/nitro-ui-lottie/commit/091ac013151d8096a01cd397a7670d541b17d2e4))
* **ios:** assert in debug builds that Lottie handles a window move first ([0da59db](https://github.com/hobo-devs/nitro-ui-lottie/commit/0da59dbd1c74760424b829118dc3aeabbd0c322e))
* **ios:** cache URL and dotLottie compositions by URL ([853aced](https://github.com/hobo-devs/nitro-ui-lottie/commit/853aced419493764b58cb53c233facf79a5279e4))
* **ios:** implement playback, sources, cache and filters per the spec ([17df610](https://github.com/hobo-devs/nitro-ui-lottie/commit/17df610e846b497bce310a18903c07cdea3f5ae6))
* **ios:** reload on a recyclingKey change ([2319307](https://github.com/hobo-devs/nitro-ui-lottie/commit/2319307c8ca19de1674e1b1b49cfb48589c4c2ff))
* **lottie:** add debug-only view and load counters ([72f4097](https://github.com/hobo-devs/nitro-ui-lottie/commit/72f409770a9b99ba313d3db53674c984ec33e5d3))
* **lottie:** add NitroUI package skeleton, spec and wrapper ([0e8b686](https://github.com/hobo-devs/nitro-ui-lottie/commit/0e8b6867ace89d233eab3a12bf696154b31b63d3))
* **lottie:** deliver callbacks after the ref attaches, synchronously ([bfc9cca](https://github.com/hobo-devs/nitro-ui-lottie/commit/bfc9cca126eacd3e14fc982e858955055bcfda38))
* **perf:** add the PerfHud app module ([3e07cb3](https://github.com/hobo-devs/nitro-ui-lottie/commit/3e07cb3bbce44e71da44bdcb8961fa900b79cc57))
* **spec:** add a native duration prop and drop the v7 speed math ([ee4ba77](https://github.com/hobo-devs/nitro-ui-lottie/commit/ee4ba773ecdf843e5e46ceae37cfdf7604ea98d6))
* **spec:** add recyclingKey for list rows with the same source ([b52d86c](https://github.com/hobo-devs/nitro-ui-lottie/commit/b52d86ca1f8857da4a04e5945783c26cc24ac0d3))


### Bug Fixes

* **android:** end the run in flight when an autoPlay start waits ([9cf6793](https://github.com/hobo-devs/nitro-ui-lottie/commit/9cf6793b56be662ab1d00ec074bcae30a78ab480))
* **android:** fall back to a system font for text layers ([26a60f5](https://github.com/hobo-devs/nitro-ui-lottie/commit/26a60f583100ca395210dbb3a6c68cd4d8a37510))
* **android:** ignore a second listener call from a finished task ([9f3aca4](https://github.com/hobo-devs/nitro-ui-lottie/commit/9f3aca435e64326d19f63050a1085a5a7ed96c3b))
* **android:** keep the stored range for resume() and pending starts ([41947bd](https://github.com/hobo-devs/nitro-ui-lottie/commit/41947bd1296b7f5e65b048fc777f687baaf83b6d))
* **android:** let an explicit play() or resume() win over autoPlay ([2a28575](https://github.com/hobo-devs/nitro-ui-lottie/commit/2a28575846d7bd24ecb3662a99e0ee11f12b6f18))
* **android:** make colorFilters match "**" and clear removed entries ([2fba4a1](https://github.com/hobo-devs/nitro-ui-lottie/commit/2fba4a17b050e7a86079a23e03d5dd2a9aa8060d))
* **android:** make resume() a no-op while a run is in flight ([1adcbb6](https://github.com/hobo-devs/nitro-ui-lottie/commit/1adcbb6f2e9ce94e10908cc1d901541bd74678d7))
* **android:** park seeks and address the whole composition ([ac75cac](https://github.com/hobo-devs/nitro-ui-lottie/commit/ac75caca51362eec62385940295a65a5b8f88a0f))
* **android:** pause a view that leaves the window under a hidden parent ([daf98b9](https://github.com/hobo-devs/nitro-ui-lottie/commit/daf98b9659457512065a2214cb0aead35644a52b))
* **android:** release the composition when the view is disposed ([b8c5feb](https://github.com/hobo-devs/nitro-ui-lottie/commit/b8c5febd3791861730dc25fba76edd36af0b8399))
* **android:** use no view layer when hardware acceleration is off ([19cc303](https://github.com/hobo-devs/nitro-ui-lottie/commit/19cc303711df19c98ace507d97a80632ae5ad187))
* **ios:** count a bundled-name cache hit as a cache hit ([0417313](https://github.com/hobo-devs/nitro-ui-lottie/commit/04173134e4c9ae15e6043188b6dc4e2a7ea766e7))
* **ios:** drop callbacks and the window hook in dispose() ([0fa3d30](https://github.com/hobo-devs/nitro-ui-lottie/commit/0fa3d3059a71ad0c426c107166da040c2f2cf97b))
* **ios:** install color filters after each composition loads ([990b5c7](https://github.com/hobo-devs/nitro-ui-lottie/commit/990b5c779413d1c985a76705ce62f8c395052e6a))
* **ios:** keep a pending explicit start on resume() ([71420e4](https://github.com/hobo-devs/nitro-ui-lottie/commit/71420e4c14f8faf12494eee46e88d460e6ab4335))
* **ios:** let an explicit play() win over autoPlay; stop before emit ([005c6f6](https://github.com/hobo-devs/nitro-ui-lottie/commit/005c6f6b3f77a3c1cc6a7a30f728dfc1dd3e8fb2))
* **ios:** make a seek clear pendingStart, also with no composition ([ef0501a](https://github.com/hobo-devs/nitro-ui-lottie/commit/ef0501ab3e0f93ed042b4a4c3af36de264598c6c))
* **ios:** match ** color filters on the main-thread engine ([ef6ac16](https://github.com/hobo-devs/nitro-ui-lottie/commit/ef6ac16824cfeb0965d0b0742104aa52127401b5))
* **ios:** pause on window exit and continue once after Lottie's entry ([a56abe3](https://github.com/hobo-devs/nitro-ui-lottie/commit/a56abe307c0c69fe774a4e1b7c832b6e4c1c3e32))
* **ios:** reject color filter keypaths that contain a line break ([6b94237](https://github.com/hobo-devs/nitro-ui-lottie/commit/6b94237f70642ab07fc372ca2429ca6fb9083a9b))
* **ios:** replay a stored range from its start after it finished ([cf77d3d](https://github.com/hobo-devs/nitro-ui-lottie/commit/cf77d3d6635196548fac2825a96c273b4f0d6372))
* **ios:** set loop and speed before a render mode change continues ([7d8d474](https://github.com/hobo-devs/nitro-ui-lottie/commit/7d8d474188e5546f080b3a1c1acf2e195a6cb98d))
* **ios:** unzip each dotLottie load into its own temp folder ([f24fb68](https://github.com/hobo-devs/nitro-ui-lottie/commit/f24fb6851ba9585ea3a3d4790338a3ce24a47817))
* **lottie:** clamp ranges and use one end rule for resume and entry ([9017464](https://github.com/hobo-devs/nitro-ui-lottie/commit/901746480f2c4daa34bfa9de05da388e42c286c8))
* **lottie:** detect dotLottie sources by the URL path only ([bfa203b](https://github.com/hobo-devs/nitro-ui-lottie/commit/bfa203b18c50878b64ab22fd4054c83273c177cb))
* **lottie:** queue events for a native view created after mount ([90b9b26](https://github.com/hobo-devs/nitro-ui-lottie/commit/90b9b2608ff4248c9c40291cb24c2f60e72574c6))
* **lottie:** send only finite progress values in 0 to 1 ([2d727eb](https://github.com/hobo-devs/nitro-ui-lottie/commit/2d727ebffe7b03a45f8a8cc8a207de46e9a63e0b))


### Performance Improvements

* **android:** open local animation files only when lottie reads them ([25f0b37](https://github.com/hobo-devs/nitro-ui-lottie/commit/25f0b3754464bb68eeed5dcccb55e9355c01200e))
* **ios:** set contentMode only when resizeMode changes ([c9bd650](https://github.com/hobo-devs/nitro-ui-lottie/commit/c9bd650caeb5b569840b2a0b7acefd730eb9846d))
