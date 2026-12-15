cmake_minimum_required(VERSION 3.20)

# src/ → offidia.html Build. Runs node tools/build.mjs --keep-doc.
#
# Doc preservation: in edit mode the app rewrites the #offidia-doc block and <title> in offidia.html, so,
# written offidia.html contains a document different from src/doc.json. --keep-doc leaves both as-is and
# only rebundles the app (CSS/JS/skeleton) from src. Without the option, it stops without overwriting in this case (exit code 3),
# --reset-doc discards the document — Neither is what this command is for.
# offidia.html To reset to the starter document (src/doc.json), run node tools/build.mjs --reset-doc directly.
# offidia.html is not version-controlled (.gitignore). If missing, this command creates it from the starter document.
#
# Commands are scanned only in .hecaton/.command at the repository root. The copy in the worktree is for git distribution, so fix both together.
# Target is src/ and offidia.html in WORKTREE_PATH (the workspace where the command ran).
#
# execute_process Do not omit the ENCODING — build.mjs the Korean output (UTF-8) is corrupted.

set(OFFIDIA_EXECUTE_PROCESS_ENCODING)
if(WIN32)
    set(OFFIDIA_EXECUTE_PROCESS_ENCODING ENCODING UTF-8)
endif()

# hecaton Passes the workspace root via -DWORKTREE_PATH. Fallback for running directly with cmake -P.
if(NOT DEFINED WORKTREE_PATH OR WORKTREE_PATH STREQUAL "")
    get_filename_component(WORKTREE_PATH "${CMAKE_CURRENT_LIST_DIR}/../.." ABSOLUTE)
endif()

set(BUILD_SCRIPT "${WORKTREE_PATH}/tools/build.mjs")
if(NOT EXISTS "${BUILD_SCRIPT}")
    message(FATAL_ERROR "Build script not found: ${BUILD_SCRIPT}")
endif()

find_program(NODE_EXECUTABLE node)
if(NOT NODE_EXECUTABLE)
    message(FATAL_ERROR "node not found. Install Node.js or add it to PATH.")
endif()

if(DEFINED BRANCH_NAME AND NOT BRANCH_NAME STREQUAL "")
    message(STATUS "Building offidia on ${BRANCH_NAME}...")
else()
    message(STATUS "Building offidia in ${WORKTREE_PATH}...")
endif()

# Do not capture — build.mjs lets the output stream through as-is.
execute_process(
    COMMAND "${NODE_EXECUTABLE}" "${BUILD_SCRIPT}" --keep-doc
    WORKING_DIRECTORY "${WORKTREE_PATH}"
    RESULT_VARIABLE build_result
    ${OFFIDIA_EXECUTE_PROCESS_ENCODING}
)

if(NOT build_result EQUAL 0)
    message(FATAL_ERROR "Build failed (${build_result})")
endif()

message(STATUS "Build succeeded: ${WORKTREE_PATH}/offidia.html")
