// Local persistence for the last synced NAV quotes and scheme details, so the
// app keeps showing the previous NAV while the backend is unreachable.
//
// `dart:io` cannot live in the same library as browser code, so the platform
// implementation is selected at compile time.
export 'nav_local_cache_stub.dart'
    if (dart.library.io) 'nav_local_cache_io.dart';
