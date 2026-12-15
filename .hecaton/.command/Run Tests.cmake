cmake_minimum_required(VERSION 3.20)

# Run all interaction tests. Runs node tools/test.mjs (tests/*.test.js in headless Chromium).
#
# Test target is not the repo's offidia.html but a fresh "test copy" bundled from src.
#   - The repo's offidia.html contains a user document written by the app, so test.mjs first runs
#     build.mjs --check does not pass that check (fails if the document differs from src/doc.json). Tests assuming the starter document
#     also exist. So it bundles src and the starter document (src/doc.json) separately in an OS temp folder, and via OFFIDIA_HTML
#     runs with --no-check pointing at that copy.
#   - So it tests src as-is now (without rebundling offidia.html), and the repo's offidia.html is
#     neither read nor written. Copies are kept separate per worktree path (so parallel runs don't clash).
#
# playwright-core is not put in the repo (tools/test.mjs header comment). The OFFIDIA_PLAYWRIGHT env var or
# NODE_PATH if present, uses it; otherwise uses the one installed in ~/offidia-pw. If not there either, first
# time, installs with npm. The harness finds the Chromium downloaded by playwright itself for the browser
# (otherwise npx playwright-core install chromium-headless-shell, or OFFIDIA_CHROMIUM=<executable>).
#
# Commands are scanned only in .hecaton/.command at the repository root. The copy in the worktree is for git distribution, so fix both together.
#
# execute_process Do not omit the ENCODING — test.mjs the Korean output (UTF-8) is corrupted.

set(OFFIDIA_EXECUTE_PROCESS_ENCODING)
if(WIN32)
    set(OFFIDIA_EXECUTE_PROCESS_ENCODING ENCODING UTF-8)
endif()

# hecaton Passes the workspace root via -DWORKTREE_PATH. Fallback for running directly with cmake -P.
if(NOT DEFINED WORKTREE_PATH OR WORKTREE_PATH STREQUAL "")
    get_filename_component(WORKTREE_PATH "${CMAKE_CURRENT_LIST_DIR}/../.." ABSOLUTE)
endif()

foreach(script build.mjs test.mjs)
    if(NOT EXISTS "${WORKTREE_PATH}/tools/${script}")
        message(FATAL_ERROR "Script not found: ${WORKTREE_PATH}/tools/${script}")
    endif()
endforeach()

find_program(NODE_EXECUTABLE node)
if(NOT NODE_EXECUTABLE)
    message(FATAL_ERROR "node not found. Install Node.js or add it to PATH.")
endif()

if(DEFINED BRANCH_NAME AND NOT BRANCH_NAME STREQUAL "")
    message(STATUS "Running offidia tests on ${BRANCH_NAME}...")
else()
    message(STATUS "Running offidia tests in ${WORKTREE_PATH}...")
endif()

# ----------------------------------------------------------------------------
# 1Step: locate playwright-core
# ----------------------------------------------------------------------------
if(DEFINED ENV{OFFIDIA_PLAYWRIGHT} AND NOT "$ENV{OFFIDIA_PLAYWRIGHT}" STREQUAL "")
    message(STATUS "[1/3] playwright-core: $ENV{OFFIDIA_PLAYWRIGHT} (OFFIDIA_PLAYWRIGHT)")
elseif(DEFINED ENV{NODE_PATH} AND NOT "$ENV{NODE_PATH}" STREQUAL "")
    message(STATUS "[1/3] playwright-core: NODE_PATH searches in ($ENV{NODE_PATH})")
else()
    if(WIN32)
        set(user_home "$ENV{USERPROFILE}")
    else()
        set(user_home "$ENV{HOME}")
    endif()
    file(TO_CMAKE_PATH "${user_home}" user_home)
    set(PW_HOME "${user_home}/offidia-pw")
    set(PW_DIR "${PW_HOME}/node_modules/playwright-core")

    if(NOT EXISTS "${PW_DIR}/package.json")
        find_program(NPM_EXECUTABLE NAMES npm.cmd npm)
        if(NOT NPM_EXECUTABLE)
            message(FATAL_ERROR "playwright-core not found and npm could not find it. Install playwright-core in ${PW_HOME} or set OFFIDIA_PLAYWRIGHT.")
        endif()
        message(STATUS "[1/3] playwright-core missing, installing in ${PW_HOME} (first time only)...")
        file(MAKE_DIRECTORY "${PW_HOME}")
        # package.json Without it, npm finds package.json in a parent folder and installs in the wrong place.
        if(NOT EXISTS "${PW_HOME}/package.json")
            file(WRITE "${PW_HOME}/package.json" "{\n  \"name\": \"offidia-pw\",\n  \"private\": true\n}\n")
        endif()
        execute_process(
            COMMAND "${NPM_EXECUTABLE}" install --no-audit --no-fund playwright-core
            WORKING_DIRECTORY "${PW_HOME}"
            RESULT_VARIABLE npm_result
            ${OFFIDIA_EXECUTE_PROCESS_ENCODING}
        )
        if(NOT npm_result EQUAL 0 OR NOT EXISTS "${PW_DIR}/package.json")
            message(FATAL_ERROR "playwright-core Installation failed (${npm_result})")
        endif()
    endif()

    message(STATUS "[1/3] playwright-core: ${PW_DIR}")
    set(ENV{OFFIDIA_PLAYWRIGHT} "${PW_DIR}")
endif()

# ----------------------------------------------------------------------------
# 2Step: bundle test copy (src + starter document → OS Temp folder)
# ----------------------------------------------------------------------------
if(WIN32)
    set(tmp_root "$ENV{TEMP}")
else()
    set(tmp_root "$ENV{TMPDIR}")
endif()
if(tmp_root STREQUAL "")
    set(tmp_root "/tmp")
endif()
file(TO_CMAKE_PATH "${tmp_root}" tmp_root)
string(SHA1 worktree_hash "${WORKTREE_PATH}")
string(SUBSTRING "${worktree_hash}" 0 10 worktree_hash)
set(TEST_HTML_DIR "${tmp_root}/offidia-run-tests-${worktree_hash}")
set(TEST_HTML "${TEST_HTML_DIR}/offidia.html")
file(MAKE_DIRECTORY "${TEST_HTML_DIR}")

message(STATUS "[2/3] Building test copy: ${TEST_HTML}")
# --reset-doc: The copy's document is always the starter document (overwrites a leftover copy from a previous run).
execute_process(
    COMMAND "${NODE_EXECUTABLE}" "${WORKTREE_PATH}/tools/build.mjs" --reset-doc --out "${TEST_HTML}"
    WORKING_DIRECTORY "${WORKTREE_PATH}"
    RESULT_VARIABLE build_result
    ${OFFIDIA_EXECUTE_PROCESS_ENCODING}
)
if(NOT build_result EQUAL 0)
    message(FATAL_ERROR "Build failed (${build_result})")
endif()

# ----------------------------------------------------------------------------
# 3Step: tests
# ----------------------------------------------------------------------------
message(STATUS "[3/3] Running tests...")
set(ENV{OFFIDIA_HTML} "${TEST_HTML}")
# Do not capture — Streams progress one line per test.
execute_process(
    COMMAND "${NODE_EXECUTABLE}" "${WORKTREE_PATH}/tools/test.mjs" --no-check
    WORKING_DIRECTORY "${WORKTREE_PATH}"
    RESULT_VARIABLE test_result
    ${OFFIDIA_EXECUTE_PROCESS_ENCODING}
)

if(test_result EQUAL 3)
    message(FATAL_ERROR "Test not ready (playwright-core · Chromium · target file) — See guidance above.")
elseif(NOT test_result EQUAL 0)
    message(FATAL_ERROR "Some tests failed (${test_result})")
endif()

message(STATUS "All tests passed!")
