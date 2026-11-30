# shellcheck shell=bash
# shellcheck disable=SC2034  # INVOKING_* and UNDER_SUDO are used by the scripts that source this
# Helpers for scripts that may be run with sudo (for example when Docker needs root).
#
# Under sudo, $HOME is /root, so anything placed under "$HOME/Documents" ends up in
# /root/Documents where the person who ran the script can't reach it. These helpers
# find the person who ran sudo, so files go to their own home folder and stay theirs.

# Sets INVOKING_USER, INVOKING_HOME, INVOKING_UID, INVOKING_GID and UNDER_SUDO
# (true when running as root through sudo on behalf of a non-root user).
resolve_invoking_user() {
  INVOKING_USER="$(id -un)"
  INVOKING_HOME="${HOME}"
  UNDER_SUDO=false

  if [[ "${EUID}" -eq 0 && -n "${SUDO_USER:-}" && "${SUDO_USER}" != "root" ]]; then
    local home=""
    if command -v getent >/dev/null 2>&1; then
      home="$(getent passwd "${SUDO_USER}" 2>/dev/null | cut -d: -f6)"
    fi
    # macOS has no getent; fall back to tilde expansion on a validated user name
    if [[ -z "${home}" && "${SUDO_USER}" =~ ^[A-Za-z0-9._-]+$ ]]; then
      home="$(eval "echo ~${SUDO_USER}")"
    fi
    if [[ -n "${home}" && "${home}" != "~"* && -d "${home}" ]]; then
      INVOKING_USER="${SUDO_USER}"
      INVOKING_HOME="${home}"
      UNDER_SUDO=true
    else
      echo "Warning: could not find the home folder of ${SUDO_USER}; using ${HOME}" >&2
    fi
  fi

  INVOKING_UID="$(id -u "${INVOKING_USER}")"
  INVOKING_GID="$(id -g "${INVOKING_USER}")"
}

# Prints the path with a leading ~, $HOME or ${HOME} replaced by the invoking user's home.
expand_invoking_home() {
  local path="$1"
  # shellcheck disable=SC2088  # matching a literal ~ on purpose
  case "${path}" in
    "~" | '$HOME' | '${HOME}') path="${INVOKING_HOME}" ;;
    "~/"*) path="${INVOKING_HOME}/${path#"~/"}" ;;
    '$HOME/'*) path="${INVOKING_HOME}/${path#'$HOME/'}" ;;
    '${HOME}/'*) path="${INVOKING_HOME}/${path#'${HOME}/'}" ;;
  esac
  printf '%s\n' "${path}"
}

# Runs a command as the invoking user (as-is when not under sudo).
as_invoking_user() {
  if [[ "${UNDER_SUDO}" == "true" ]]; then
    sudo -u "${INVOKING_USER}" -- "$@"
  else
    "$@"
  fi
}

# Reads KEY=value from an env file (last match wins, surrounding quotes removed).
# Prints nothing when the key is absent or the file doesn't exist.
read_env_file_value() {
  local key="$1" file="$2" value
  [[ -f "${file}" ]] || return 0
  value="$(sed -n "s/^${key}=//p" "${file}" | tail -n 1)"
  value="${value%$'\r'}"
  if [[ "${value}" == \"*\" || "${value}" == \'*\' ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf '%s\n' "${value}"
}

# Picks the folder that holds the Supabase Docker files (supabase-docker/ and
# .supabase-repo/) and sets SUPABASE_DATA_ROOT. Order: SUPABASE_DATA_ROOT from the
# environment, then SUPABASE_DATA_ROOT in the repo's .env, then ~/Documents of the
# person who ran the script (even under sudo). Call resolve_invoking_user first.
resolve_supabase_data_root() {
  local repo_env_file="$1"
  local root="${SUPABASE_DATA_ROOT:-}"
  if [[ -z "${root}" ]]; then
    root="$(read_env_file_value SUPABASE_DATA_ROOT "${repo_env_file}")"
  fi
  if [[ -z "${root}" ]]; then
    root="${INVOKING_HOME}/Documents"
  fi
  SUPABASE_DATA_ROOT="$(expand_invoking_home "${root}")"
}
