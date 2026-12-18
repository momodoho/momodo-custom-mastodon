# frozen_string_literal: true

class Auth::SessionsController < Devise::SessionsController
  include ReauthConcern
  include Redisable

  MAX_2FA_ATTEMPTS_PER_HOUR = 10

  layout 'auth'

  skip_before_action :check_self_destruct!
  # momodo: `new` comes from Devise; listing it here is intentional (multi-account
  # "add account" sign-in screen while already signed in).
  # rubocop:disable Rails/LexicallyScopedActionFilter
  skip_before_action :require_no_authentication, only: [:new, :create]
  skip_before_action :require_functional!
  skip_before_action :update_user_sign_in

  prepend_before_action :check_suspicious!, only: [:create]
  before_action :require_no_authentication_unless_adding, only: [:new]
  # rubocop:enable Rails/LexicallyScopedActionFilter

  include Auth::TwoFactorAuthenticationConcern
  include Auth::SignInTokenAuthenticationConcern

  content_security_policy only: :new do |p|
    p.form_action(false)
  end

  # Two-factor and sign-in token authentication flows are implemented as a two-step flow, which
  # entirely bypass the normal `create` method by prepending a `before_action` filter calling
  # `ensure_first_authentication_step`, as `Devise::SessionsController#create` supports only
  # one-step authentication through `warden.authenticate!`.
  def create
    # If someone is already signed in, this login is an "add account" action:
    # detach the current user from Warden (keeping their session) so the posted
    # credentials authenticate as a new, additional account.
    preserve_current_session_for_add!

    super do |resource|
      # We only need to call this if this hasn't already been
      # called from one of the two-factor or sign-in token
      # authentication methods

      on_authentication_success(resource, :password) unless @on_authentication_success_called
    end
  ensure
    # A failed login leaves `create` through `throw :warden`.
    restore_preserved_session! unless @on_authentication_success_called
  end

  def destroy
    super
    session.delete(:challenge_passed_at)
    flash.delete(:notice)
  end

  # By default, sign_out wipes the session cookie, but we want to keep the redirect location
  # momodo: takes Devise's optional scope too — "add account" calls `sign_out(:user)`.
  def sign_out(*)
    return super unless continue_after?

    preserve_stored_location do
      super
    end
  end

  protected

  # In "add account" mode we deliberately show the login form to an already
  # signed-in user so they can add another account to the browser's ring.
  def adding_account?
    truthy_param?(:add) || request.env['mastodon.adding_account'].present?
  end
  helper_method :adding_account?

  def require_no_authentication_unless_adding
    return if adding_account?

    redirect_to(after_sign_in_path_for(current_user)) if user_signed_in?
  end

  # Detach the current Warden user without destroying their SessionActivation,
  # so the incoming credentials authenticate as an additional account appended
  # to the browser's ring.
  def preserve_current_session_for_add!
    # Only a fresh credential submission needs detaching. The 2FA second step
    # posts just `otp_attempt`, and `on_authentication_success` has already
    # called `sign_in` from the prepended before_action — detaching here would
    # log that user straight back out and Devise would fail the request with
    # "invalid e-mail address or password".
    return if @on_authentication_success_called || user_params[:email].blank?

    # Look at what the browser sent, not at `user_signed_in?`: that one runs the
    # login strategies, i.e. signs in with the submitted password right away, and
    # detaching *that* leaves an orphaned session behind on every login.
    @preserved_session = SessionActivation.find_by(session_id: submitted_session_id) if submitted_session_id.present?
    return if @preserved_session.nil?

    request.env['mastodon.preserve_session'] = true
    sign_out(:user)

    # Force Warden + Devise to forget the previous user within this request so
    # the posted credentials authenticate fresh (sign_out alone leaves the
    # cached user, which makes warden.authenticate! return the old account).
    warden.session_serializer.delete(:user)
    warden.instance_variable_get(:@users)&.delete(:user)
    @current_user = nil

    # Drop the active-session pointer so the previous account is not
    # re-authenticated from its `_session_id` cookie. Its SessionActivation and
    # ring entry survive (before_logout skipped deactivation), so it stays
    # switchable.
    cookies.delete('_session_id')

    request.env['mastodon.preserve_session'] = false
  end

  # Adding an account failed (e.g. mistyped password): put the account that was
  # signed in back, and let the re-rendered form stay in "add account" mode.
  def restore_preserved_session!
    return if @preserved_session.nil?

    cookies.signed['_session_id'] = { value: @preserved_session.session_id, expires: 1.year.from_now, httponly: true, same_site: :lax }
    warden.session_serializer.store(@preserved_session.user, :user)
    warden.instance_variable_get(:@users)&.delete(:user)
    request.env['mastodon.adding_account'] = true
  end

  # The `_session_id` the request came with, whatever happened to the jar since.
  def submitted_session_id
    @submitted_session_id ||= ActionDispatch::Cookies::CookieJar.build(request, request.cookies).signed['_session_id']
  end

  # Unless `allow_unverified: true` is passed, the returned user has passed
  # the first authentication step
  def find_user(allow_unverified: false)
    if user_params[:email].present?
      find_user_from_params(allow_unverified: allow_unverified)
    elsif session[:attempt_user_id]
      User.find_by(id: session[:attempt_user_id])
    end
  end

  # Unless `allow_unverified: true` is passed, the returned user has passed
  # the first authentication step
  def find_user_from_params(allow_external: true, allow_unverified: false)
    if allow_external
      user   = User.authenticate_with_ldap(user_params) if Devise.ldap_authentication
      user ||= User.authenticate_with_pam(user_params) if Devise.pam_authentication
      return user if user.present?
    end

    user = User.find_for_authentication(email: user_params[:email])
    user if user&.encrypted_password.present? && (allow_unverified || user.valid_password?(user_params[:password]))
  end

  def user_params
    params.expect(user: [:email, :password, :otp_attempt, :sign_in_token_attempt, credential: {}])
  end

  def after_sign_in_path_for(resource)
    last_url = stored_location_for(:user)

    if home_paths(resource).include?(last_url)
      root_path
    else
      last_url || root_path
    end
  end

  def require_no_authentication
    super

    # Delete flash message that isn't entirely useful and may be confusing in
    # most cases because /web doesn't display/clear flash messages.
    flash.delete(:alert) if flash[:alert] == I18n.t('devise.failure.already_authenticated')
  end

  private

  def preserve_stored_location
    original_stored_location = stored_location_for(:user)
    yield
    store_location_for(:user, original_stored_location)
  end

  def check_suspicious!
    # Password verification is skipped at this stage, it will happen later if necessary
    user = find_user(allow_unverified: true)
    @login_is_suspicious = suspicious_sign_in?(user) unless user.nil?
  end

  def home_paths(resource)
    paths = [about_path, '/explore']

    paths << short_account_path(username: resource.account) if single_user_mode? && resource.is_a?(User)

    paths
  end

  def continue_after?
    truthy_param?(:continue) || truthy_param?(:continue_to_stored_location)
  end

  def restart_session
    clear_attempt_from_session
    redirect_to new_user_session_path, alert: I18n.t('devise.failure.timeout')
  end

  # This should only ever be called with a `user` that has passed password authentication
  def register_attempt_in_session(user)
    session[:attempt_user_id]         = user.id
    session[:attempt_user_updated_at] = user.updated_at.to_s
  end

  # Return a `User` object if the current user has previously passed the first authentication step,
  # and otherwise call the provided block if they are just now passing it.
  def ensure_first_authentication_step(allow_external: false)
    if user_params[:email].present?
      user = self.resource = find_user_from_params(allow_external:)

      yield user if user

      return nil
    end

    if session[:attempt_user_id]
      user = User.find_by(id: session[:attempt_user_id])
      return if user.nil?

      # If the user record has changed since the attempt has been recorded,
      # its password or email could have changed, and we have to revoke they
      # attempt.
      if session[:attempt_user_updated_at] != user.updated_at.to_s
        restart_session
        return
      end

      self.resource = user
    end
  end

  def clear_attempt_from_session
    session.delete(:attempt_user_id)
    session.delete(:attempt_user_updated_at)
  end

  def clear_2fa_attempt_from_user(user)
    redis.del(second_factor_attempts_key(user))
  end

  def check_second_factor_rate_limits(user)
    attempts, = redis.multi do |multi|
      multi.incr(second_factor_attempts_key(user))
      multi.expire(second_factor_attempts_key(user), 1.hour)
    end

    attempts >= MAX_2FA_ATTEMPTS_PER_HOUR
  end

  def on_authentication_success(user, security_measure)
    @on_authentication_success_called = true

    fulfil_reauth_request

    clear_2fa_attempt_from_user(user)
    clear_attempt_from_session

    user.update_sign_in!(new_sign_in: true)
    sign_in(user)
    flash.delete(:notice)

    user.login_activities.create(
      request_details.merge(
        authentication_method: security_measure,
        success: true
      )
    )

    UserMailer.suspicious_sign_in(user, request.remote_ip, request.user_agent, Time.now.utc).deliver_later! if @login_is_suspicious
  end

  def suspicious_sign_in?(user)
    SuspiciousSignInDetector.new(user).suspicious?(request)
  end

  def on_authentication_failure(user, security_measure, failure_reason)
    user.login_activities.create(
      request_details.merge(
        authentication_method: security_measure,
        failure_reason: failure_reason,
        success: false
      )
    )

    # No need to send a mail for failure to log in with a sign-in token, as that goes throug a mail
    # as well
    return if security_measure == :sign_in_token

    # Only send a notification email every hour at most
    return if redis.set("2fa_failure_notification:#{user.id}", '1', ex: 1.hour, get: true).present?

    UserMailer.failed_2fa(user, request.remote_ip, request.user_agent, Time.now.utc).deliver_later!
  end

  def request_details
    {
      ip: request.remote_ip,
      user_agent: request.user_agent,
    }
  end

  def second_factor_attempts_key(user)
    "2fa_auth_attempts:#{user.id}:#{Time.now.utc.hour}"
  end

  def respond_to_on_destroy(**)
    respond_to do |format|
      format.json do
        render json: {
          redirect_to: after_sign_out_path_for(resource_name),
        }, status: 200
      end
      format.all { super(**) }
    end
  end
end
