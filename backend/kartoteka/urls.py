from django.urls import path
from . import views

urlpatterns = [
    path('', views.catalog), path('index.html', views.catalog),
    path('account/', views.account), path('account/local/<slug:action>/', views.local),
    path('account/logout/', views.signout), path('account/steam/', views.steam), path('account/steam/forget/', views.forget_steam),
    path('account/social/<slug:provider>/start/', views.social_start),
    path('account/social/<slug:provider>/callback/', views.social_callback),
    path('api/account/session/', views.session_info), path('api/account/library/', views.library_api)]
