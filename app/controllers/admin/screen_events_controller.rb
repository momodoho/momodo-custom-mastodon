# frozen_string_literal: true

# momodo: "화면 이벤트" settings. See ScreenEventWorker.
class Admin::ScreenEventsController < Admin::BaseController
  before_action :set_screen_event, only: [:edit, :update, :destroy]

  def index
    authorize :screen_event, :index?
    @screen_events = ScreenEvent.includes(:account).order(id: :desc)
  end

  def new
    authorize :screen_event, :create?
    @screen_event = ScreenEvent.new
  end

  def edit
    authorize @screen_event, :update?
  end

  def create
    authorize :screen_event, :create?
    @screen_event = ScreenEvent.new(resource_params)

    if @screen_event.save
      redirect_to admin_screen_events_path, notice: I18n.t('admin.screen_events.saved')
    else
      render :new
    end
  end

  def update
    authorize @screen_event, :update?

    if @screen_event.update(resource_params)
      redirect_to admin_screen_events_path, notice: I18n.t('admin.screen_events.saved')
    else
      render :edit
    end
  end

  def destroy
    authorize @screen_event, :destroy?
    @screen_event.destroy!
    redirect_to admin_screen_events_path, notice: I18n.t('admin.screen_events.destroyed')
  end

  private

  def set_screen_event
    @screen_event = ScreenEvent.find(params[:id])
  end

  def resource_params
    params.expect(screen_event: [:acct, :keyword, :image, :enabled])
  end
end
