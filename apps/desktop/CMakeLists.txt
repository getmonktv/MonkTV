# The desktop shell: Qt 6 (Quick, WebEngine, WebChannel) and libmpv, plus FFmpeg's libavformat (the one mpv uses) for
# progressive sources (HttpSource). Built by scripts/app.sh (macOS) and .github/workflows/desktop.yml.
cmake_minimum_required(VERSION 3.21)
project(MonkTV VERSION 0.7.0 LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.8 REQUIRED COMPONENTS Gui Network Quick WebEngineQuick WebChannelQuick OpenGL)
# macOS and Linux: pkg-config. Windows: MONKTV_MPV_DIR (mpv's dev package) and MONKTV_FFMPEG_DIR (FFmpeg's shared dev
# package), each with include/ and an import library.
if(WIN32)
  add_library(mpv_av INTERFACE)
  find_library(MPV_LIB NAMES mpv libmpv PATHS "${MONKTV_MPV_DIR}" "${MONKTV_MPV_DIR}/lib" REQUIRED NO_DEFAULT_PATH)
  find_library(AVFORMAT_LIB avformat PATHS "${MONKTV_FFMPEG_DIR}/lib" REQUIRED NO_DEFAULT_PATH)
  find_library(AVUTIL_LIB avutil PATHS "${MONKTV_FFMPEG_DIR}/lib" REQUIRED NO_DEFAULT_PATH)
  target_include_directories(mpv_av INTERFACE "${MONKTV_MPV_DIR}/include" "${MONKTV_FFMPEG_DIR}/include")
  target_link_libraries(mpv_av INTERFACE ${MPV_LIB} ${AVFORMAT_LIB} ${AVUTIL_LIB})
else()
  find_package(PkgConfig REQUIRED)
  pkg_check_modules(MPV REQUIRED IMPORTED_TARGET mpv)
  pkg_check_modules(AV REQUIRED IMPORTED_TARGET libavformat libavutil)
  add_library(mpv_av INTERFACE)
  target_link_libraries(mpv_av INTERFACE PkgConfig::MPV PkgConfig::AV)
endif()

qt_add_executable(monktv WIN32 MACOSX_BUNDLE src/main.cpp src/Player.cpp src/HttpSource.cpp src/Frame.cpp src/Links.cpp
  src/Downloads.cpp)
if(WIN32)
  # The system's media controls (NowPlaying.cpp): C++/WinRT from the Windows SDK.
  target_sources(monktv PRIVATE src/NowPlaying.cpp)
  target_link_libraries(monktv PRIVATE windowsapp)
  target_compile_options(monktv PRIVATE /permissive- /bigobj)
elseif(NOT APPLE)
  # MPRIS on the session bus (NowPlaying.cpp).
  find_package(Qt6 REQUIRED COMPONENTS DBus)
  target_sources(monktv PRIVATE src/NowPlaying.cpp)
  target_link_libraries(monktv PRIVATE Qt6::DBus)
endif()
if(APPLE)
  # Frame's full-screen animation end and its window on every Space are AppKit's; Now Playing is MediaPlayer's.
  enable_language(OBJCXX)
  target_sources(monktv PRIVATE src/FrameMac.mm)
  # ARC: the objects it keeps between calls (the poster's link and picture) stay alive, and are freed when replaced.
  set_source_files_properties(src/FrameMac.mm PROPERTIES COMPILE_OPTIONS -fobjc-arc)
  target_link_libraries(monktv PRIVATE "-framework AppKit" "-framework MediaPlayer")
endif()
qt_add_resources(monktv "qml" PREFIX "/" BASE src FILES src/main.qml)
target_link_libraries(monktv PRIVATE Qt6::Gui Qt6::Network Qt6::Quick Qt6::WebEngineQuick Qt6::WebChannelQuick Qt6::OpenGL mpv_av)
set_target_properties(monktv PROPERTIES
  OUTPUT_NAME MonkTV
  MACOSX_BUNDLE_BUNDLE_NAME MonkTV
  MACOSX_BUNDLE_GUI_IDENTIFIER tv.monk.desktop
  # Qt's own keys plus the add-on install link's scheme.
  MACOSX_BUNDLE_INFO_PLIST ${CMAKE_CURRENT_SOURCE_DIR}/Info.plist.in
  MACOSX_BUNDLE_BUNDLE_VERSION ${PROJECT_VERSION}
  MACOSX_BUNDLE_SHORT_VERSION_STRING ${PROJECT_VERSION})
install(TARGETS monktv BUNDLE DESTINATION . RUNTIME DESTINATION .)
