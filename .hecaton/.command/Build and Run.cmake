cmake_minimum_required(VERSION 3.20)

# Build and open in browser. Build command(Build.cmake — node tools/build.mjs --keep-doc)after running as-is
# WORKTREE_PATH opens offidia.html in the browser. If the build fails, it does not open.
#
# Browser: defaults to the OS default browser (the program that opens .html). Edit mode's "Save directly to file" uses the File System Access API
# only works in Chrome · Edge with it, so if the default browser differs, give the browser executable path in the OFFIDIA_BROWSER env var
# (e.g.: C:/Program Files/Google/Chrome/Application/chrome.exe). Does not wait until the browser exits.
#
# Commands are scanned only in .hecaton/.command at the repository root. The copy in the worktree is for git distribution, so fix both together.
# The build step includes Build.cmake in the same folder (see comments there for build rules such as doc preservation).

set(BUILD_COMMAND_SCRIPT "${CMAKE_CURRENT_LIST_DIR}/Build.cmake")
if(NOT EXISTS "${BUILD_COMMAND_SCRIPT}")
    message(FATAL_ERROR "Build command not found: ${BUILD_COMMAND_SCRIPT}")
endif()
# WORKTREE_PATH Fallback · finding node · build · FATAL_ERROR on failure are all handled by Build.cmake.
include("${BUILD_COMMAND_SCRIPT}")

set(OFFIDIA_HTML "${WORKTREE_PATH}/offidia.html")
if(NOT EXISTS "${OFFIDIA_HTML}")
    message(FATAL_ERROR "Built file not found: ${OFFIDIA_HTML}")
endif()

if(DEFINED ENV{OFFIDIA_BROWSER} AND NOT "$ENV{OFFIDIA_BROWSER}" STREQUAL "")
    set(browser "$ENV{OFFIDIA_BROWSER}")
    if(NOT EXISTS "${browser}")
        message(FATAL_ERROR "OFFIDIA_BROWSER Could not find the browser for: ${browser}")
    endif()
    message(STATUS "Opening ${OFFIDIA_HTML} in ${browser}...")
else()
    set(browser "")
    message(STATUS "Opening ${OFFIDIA_HTML} in the default browser...")
endif()

# Launches the browser and returns immediately (waiting for the browser process would never end the command).
if(WIN32)
    file(TO_NATIVE_PATH "${OFFIDIA_HTML}" target)
    if(browser STREQUAL "")
        set(open_command cmd /c start "" "${target}")
    else()
        file(TO_NATIVE_PATH "${browser}" browser)
        set(open_command cmd /c start "" "${browser}" "${target}")
    endif()
elseif(APPLE)
    if(browser STREQUAL "")
        set(open_command open "${OFFIDIA_HTML}")
    else()
        set(open_command open -a "${browser}" "${OFFIDIA_HTML}")
    endif()
else()
    if(browser STREQUAL "")
        set(browser xdg-open)
    endif()
    set(open_command sh -c "\"$0\" \"$1\" >/dev/null 2>&1 &" "${browser}" "${OFFIDIA_HTML}")
endif()

execute_process(
    COMMAND ${open_command}
    RESULT_VARIABLE open_result
)
if(NOT open_result EQUAL 0)
    message(FATAL_ERROR "Could not open the browser (${open_result}): ${OFFIDIA_HTML}")
endif()

message(STATUS "Opened: ${OFFIDIA_HTML}")
